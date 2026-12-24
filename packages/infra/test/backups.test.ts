import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { afterEach, beforeEach, describe, expect, it } from "@effect/vitest"
import { Clock, Effect } from "effect"
import { SqlClient } from "effect/sql"
import { TestClock } from "effect/testing"
import { backUp, copies, databaseFile, restore, sqlLayer } from "../src/index.ts"

let root = ""
let places = { dataDir: "", backupDir: "" }
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "umilka-backup-"))
  places = { dataDir: join(root, "data"), backupDir: join(root, "backups") }
  mkdirSync(places.dataDir)
  mkdirSync(places.backupDir)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

/** Works on the database as the running app has it open: WAL mode, its own connection. */
const whileOpen = <A, E>(use: Effect.Effect<A, E, SqlClient.SqlClient>, dataDir = places.dataDir) =>
  Effect.suspend(() => Effect.provide(use, sqlLayer(databaseFile(dataDir))))
const addLearner = (name: string) =>
  SqlClient.SqlClient.use(
    (sql) =>
      sql`INSERT INTO users (id, username, display_name, role, created_at) VALUES (${name}, ${name}, '', 'user', 0)`,
  )
const learners = SqlClient.SqlClient.use((sql) => sql<{ id: string }>`SELECT id FROM users ORDER BY id`).pipe(
  Effect.map((rows) => rows.map(({ id }) => id)),
)
const backup = (keep = 3) => Effect.suspend(() => backUp({ ...places, keep }))
const putBack = (copy: string, replace = false, dataDir = places.dataDir) =>
  Effect.suspend(() => restore({ ...places, dataDir, copy, replace }))
const nextDay = TestClock.adjust("1 day")

describe("backup", () => {
  it.effect("copies what the running app has committed, as one private file that opens alone", () =>
    Effect.gen(function* () {
      const { name } = yield* whileOpen(Effect.andThen(addLearner("ada"), backup()))
      expect(name).toBe("app-1970-01-01T00-00-00Z.sqlite")
      expect(readdirSync(places.backupDir)).toEqual([name])
      expect(statSync(join(places.backupDir, name)).mode & 0o777).toBe(0o600)
      const copy = new DatabaseSync(join(places.backupDir, name), { readOnly: true })
      expect(copy.prepare("SELECT id FROM users").all()).toEqual([{ id: "ada" }])
      copy.close()
    }),
  )

  it.effect("keeps the newest copies and touches no other file", () =>
    Effect.gen(function* () {
      writeFileSync(join(places.backupDir, "app-notes.txt"), "")
      yield* whileOpen(Effect.forEach([1, 2, 3, 4, 5], () => Effect.andThen(backup(), nextDay)))
      const days = ["05", "04", "03"].map((day) => `app-1970-01-${day}T00-00-00Z.sqlite`)
      expect(yield* copies(places.backupDir)).toEqual(days)
      expect(readdirSync(places.backupDir)).toContain("app-notes.txt")
    }),
  )

  it.effect("removes no old copy when it cannot make a new one, and leaves no half of one", () =>
    Effect.gen(function* () {
      yield* whileOpen(Effect.asVoid(backup()))
      const [good] = readdirSync(places.backupDir)
      yield* nextDay
      writeFileSync(databaseFile(places.dataDir), "this is no database, whatever its name says")
      yield* Effect.flip(backup(1))
      expect(readdirSync(places.backupDir)).toEqual([good])
      rmSync(databaseFile(places.dataDir))
      expect(yield* Effect.flip(backup(1))).toMatchObject({ message: expect.stringContaining("no database at") })
      expect(readdirSync(places.dataDir)).not.toContain("app.sqlite")
    }),
  )

  it.effect("removes what a killed run left, and not what another backup is writing", () =>
    Effect.gen(function* () {
      yield* nextDay
      const now = yield* Clock.currentTimeMillis
      for (const [name, minutes] of [
        ["app-1970-01-01T09-00-00Z.sqlite.partial-journal", 61],
        ["app-1970-01-01T23-59-00Z.sqlite.partial", 1],
      ] as const) {
        writeFileSync(join(places.backupDir, name), "")
        utimesSync(join(places.backupDir, name), new Date(now), new Date(now - minutes * 60_000))
      }
      yield* whileOpen(Effect.asVoid(backup()))
      expect(readdirSync(places.backupDir).filter((name) => name.includes(".partial"))).toEqual([
        "app-1970-01-01T23-59-00Z.sqlite.partial",
      ])
    }),
  )
})

describe("restore", () => {
  it.effect("puts the latest copy, or a named one, into an empty directory", () =>
    Effect.gen(function* () {
      yield* whileOpen(Effect.andThen(addLearner("ada"), backup()))
      yield* nextDay
      yield* whileOpen(Effect.andThen(addLearner("bob"), backup()))
      const [, older = ""] = yield* copies(places.backupDir)
      for (const [copy, expected] of [
        ["latest", ["ada", "bob"]],
        [older, ["ada"]],
      ] as const) {
        const dataDir = mkdtempSync(join(root, "empty-"))
        expect((yield* putBack(copy, false, dataDir)).aside).toBeNull()
        expect(yield* whileOpen(learners, dataDir)).toEqual(expected)
      }
      expect(yield* Effect.flip(putBack("../data/app.sqlite"))).toMatchObject({
        message: expect.stringContaining("there is no copy"),
      })
    }),
  )

  it.effect("replaces a database only when told to, never under a running app, and keeps the old one", () =>
    Effect.gen(function* () {
      yield* whileOpen(Effect.andThen(addLearner("ada"), backup()))
      yield* whileOpen(
        Effect.gen(function* () {
          yield* addLearner("bob")
          expect(yield* Effect.flip(putBack("latest"))).toMatchObject({ message: expect.stringContaining("--replace") })
          expect(yield* Effect.flip(putBack("latest", true))).toMatchObject({
            message: expect.stringContaining("stop the app first"),
          })
          expect(yield* learners).toEqual(["ada", "bob"])
          expect(readdirSync(places.dataDir)).not.toContain("app.sqlite.partial")
        }),
      )
      const { aside } = yield* putBack("latest", true)
      expect(yield* whileOpen(learners)).toEqual(["ada"])
      const old = new DatabaseSync(aside ?? "")
      expect(old.prepare("SELECT count(*) AS n FROM users").get()).toEqual({ n: 2 })
      old.close()
    }),
  )

  it.effect("replaces a damaged database, and refuses a damaged copy", () =>
    Effect.gen(function* () {
      const { name } = yield* whileOpen(Effect.andThen(addLearner("ada"), backup()))
      writeFileSync(databaseFile(places.dataDir), "damaged".repeat(1000))
      yield* putBack("latest", true)
      expect(yield* whileOpen(learners)).toEqual(["ada"])
      writeFileSync(join(places.backupDir, name), "damaged".repeat(1000))
      yield* Effect.flip(putBack("latest", true))
      expect(yield* whileOpen(learners)).toEqual(["ada"])
    }),
  )
})
