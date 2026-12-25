/**
 * Copies of the database: made while the app runs, and put back while it does not. A copy is one file
 * that needs nothing beside it. It exists under its name only once it is whole and checked.
 */
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  fsyncSync,
  openSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { Clock, Data, Effect } from "effect"
import { databaseFile } from "./sql.ts"

export class BackupFailed extends Data.TaggedError("BackupFailed")<{ readonly message: string }> {}

interface Places {
  readonly dataDir: string
  readonly backupDir: string
}

const partial = ".partial"
/** Names sort by age. */
const isCopy = (name: string) => /^app-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ\.sqlite$/.test(name)
/** A copy that is being written changes all the time. One that did not for an hour was left by a killed run. */
const staleAfterMs = 60 * 60 * 1000
const stamp = (now: number) => `${new Date(now).toISOString().slice(0, 19).replaceAll(":", "-")}Z`

const attempt = <A>(run: () => A): Effect.Effect<A, BackupFailed> =>
  Effect.try({
    try: run,
    catch: (cause) =>
      cause instanceof BackupFailed
        ? cause
        : new BackupFailed({ message: cause instanceof Error ? cause.message : String(cause) }),
  })
const fail = (message: string): never => {
  throw new BackupFailed({ message })
}

const withDatabase = <A>(file: string, use: (database: DatabaseSync) => A, readOnly = false): A => {
  const database = new DatabaseSync(file, { timeout: 5_000, readOnly })
  try {
    return use(database)
  } finally {
    database.close()
  }
}

/** So that a power cut after "done" does not undo it. Works on directories too. */
const toDisk = (path: string) => {
  const descriptor = openSync(path, "r")
  try {
    fsyncSync(descriptor)
  } finally {
    closeSync(descriptor)
  }
}

/** Half a file must not stay: a full disk is one reason to fail, and the app writes to it too. */
const orRemove = (file: string, make: () => void) => {
  try {
    make()
  } catch (cause) {
    rmSync(file, { force: true })
    throw cause
  }
}

/** Every page is sound, and it is this app's database. */
const check = (file: string) =>
  withDatabase(
    file,
    (database) => {
      const [first] = database.prepare("PRAGMA integrity_check").all()
      if (first?.integrity_check !== "ok") fail(`the copy is damaged: ${String(first?.integrity_check)}`)
      database.prepare("SELECT count(*) FROM effect_sql_migrations").get()
    },
    true,
  )

const newestFirst = (backupDir: string) => readdirSync(backupDir).filter(isCopy).sort().reverse()

export const copies = (backupDir: string): Effect.Effect<ReadonlyArray<string>, BackupFailed> =>
  attempt(() => newestFirst(backupDir))

/** Copies the database, and only then removes all but the newest `keep` copies. */
export const backUp = ({
  dataDir,
  backupDir,
  keep,
}: Places & { readonly keep: number }): Effect.Effect<
  { readonly name: string; readonly bytes: number; readonly removed: ReadonlyArray<string> },
  BackupFailed
> =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    attempt(() => {
      const from = databaseFile(dataDir)
      // Opening it would make an empty one, and an empty copy that looks like a good one.
      if (!existsSync(from)) fail(`no database at ${from}`)
      for (const name of readdirSync(backupDir).filter((one) => one.includes(partial))) {
        // Another backup may be at work, and may finish between these lines.
        const file = statSync(join(backupDir, name), { throwIfNoEntry: false })
        if (file && file.mtimeMs < now - staleAfterMs) rmSync(join(backupDir, name), { force: true })
      }

      const name = `app-${stamp(now)}.sqlite`
      const unfinished = join(backupDir, name + partial)
      // VACUUM INTO accepts an empty file, and leaves its mode alone.
      writeFileSync(unfinished, "", { mode: 0o600, flag: "wx" })
      orRemove(unfinished, () => {
        withDatabase(from, (database) => database.prepare("VACUUM INTO ?").run(unfinished))
        check(unfinished)
        toDisk(unfinished)
      })
      renameSync(unfinished, join(backupDir, name))
      toDisk(backupDir)

      const removed = newestFirst(backupDir).slice(keep)
      for (const old of removed) rmSync(join(backupDir, old))
      return { name, bytes: statSync(join(backupDir, name)).size, removed }
    }),
  )

/** SQLite's "database is locked". */
const isBusy = (cause: unknown) => cause instanceof Error && "errcode" in cause && cause.errcode === 5

/** Moves the current database out of the way, and never deletes it. */
const setAside = (file: string, now: number): string => {
  try {
    // Leaving WAL mode writes the log into the file, and works only for the last connection there is.
    withDatabase(file, (database) => database.exec("PRAGMA journal_mode = DELETE"))
  } catch (cause) {
    if (isBusy(cause)) fail("something still uses the database: stop the app first")
    // A damaged database cannot be opened, and is a reason to be here.
  }
  const aside = `${file}.replaced-${stamp(now)}`
  for (const suffix of ["", "-wal", "-shm"]) {
    if (existsSync(file + suffix)) renameSync(file + suffix, aside + suffix)
  }
  return aside
}

/** Puts a copy where the app looks for its database. `copy` is a name, or "latest". */
export const restore = ({
  dataDir,
  backupDir,
  copy,
  replace,
}: Places & { readonly copy: string; readonly replace: boolean }): Effect.Effect<
  { readonly name: string; readonly aside: string | null },
  BackupFailed
> =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    attempt(() => {
      const all = newestFirst(backupDir)
      const name = copy === "latest" ? all[0] : all.find((one) => one === copy)
      if (name === undefined) return fail(copy === "latest" ? "there is no copy yet" : `there is no copy ${copy}`)
      const from = join(backupDir, name)
      const to = databaseFile(dataDir)
      check(from)
      if (existsSync(to) && !replace) fail(`${to} exists. Stop the app, then add --replace to set it aside`)

      const unfinished = to + partial
      rmSync(unfinished, { force: true })
      let aside: string | null = null
      orRemove(unfinished, () => {
        copyFileSync(from, unfinished)
        chmodSync(unfinished, 0o600)
        toDisk(unfinished)
        if (existsSync(to)) aside = setAside(to, now)
        renameSync(unfinished, to)
      })
      toDisk(dataDir)
      return { name, aside }
    }),
  )
