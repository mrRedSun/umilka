/**
 * A learner works on the last release. The compile machine and then the app are upgraded as
 * docs/OPERATIONS.md says, and taken back. Nothing the learner had may be gone at any step, and they can
 * go on. The old pages are those of another checkout, so this only uses what both have: the addresses of
 * steps, and what learner.ts and e2e/app.ts find on an exercise and a quiz.
 */
import { cpSync } from "node:fs"
import { join } from "node:path"
import type { Page } from "playwright"
import { afterAll, beforeAll, expect, inject, it } from "vitest"
import { heading } from "../../e2e/accounts.ts"
import { exercise, live, savedFilesAreIn, step } from "../../e2e/app.ts"
import { right } from "../../e2e/programs.ts"
import { docker } from "../../support/sandbox.ts"
import { goOn, inviteLearner, progress, setUpAdmin, solveStep } from "../learner.ts"
import { makeStack, type Stack } from "../stack.ts"

const { images, compiler: machine } = inject("surroundings")
const { old, next } = inject("release")
const stack = makeStack({ from: old.files })
beforeAll(() => stack.up())
afterAll(() => stack.remove())

/** Exercises with something typed into them that was never checked. */
const kept = 'fn main() {\n    println!("a draft nobody checked");\n}\n'
const drafts = {
  /** Never checked, to the end. */
  kept: { lesson: "values", id: "make-it-mutable", text: kept },
  seconds: { lesson: "arithmetic", id: "seconds-in-days", text: right["seconds-in-days"] },
  types: { lesson: "arithmetic", id: "one-type-per-variable", text: right["one-type-per-variable"] },
  fibonacci: { lesson: "arithmetic", id: "fibonacci", text: right.fibonacci },
} as const
type Draft = (typeof drafts)[keyof typeof drafts]

interface Database {
  readonly migrations: ReadonlyArray<string>
  readonly schema: ReadonlyArray<{ readonly name: string; readonly sql: string }>
  /** Every row of every table. */
  readonly rows: Readonly<Record<string, ReadonlyArray<Readonly<Record<string, unknown>>>>>
}

const database = async (of: Stack): Promise<Database> =>
  JSON.parse(
    await of.inside(`
      import { DatabaseSync } from "node:sqlite"
      const db = new DatabaseSync("/data/app.sqlite")
      const all = (sql) => db.prepare(sql).all()
      const tables = all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      console.log(JSON.stringify({
        migrations: all("SELECT name FROM effect_sql_migrations ORDER BY migration_id").map(({ name }) => name),
        schema: all("SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name"),
        rows: Object.fromEntries(tables.map(({ name }) => [name, all('SELECT * FROM "' + name + '"')])),
      }, (_, value) => value instanceof Uint8Array ? Buffer.from(value).toString("hex") : value))`),
  )

/** Rows that were there and are not any more, or not with what they had. A new column changes nothing. */
const lost = (before: Database, after: Database) =>
  Object.entries(before.rows).flatMap(([table, rows]) =>
    rows
      .filter(
        (row) =>
          !after.rows[table]?.some((now) => Object.entries(row).every(([column, value]) => now[column] === value)),
      )
      .map((row) => `${table}: ${JSON.stringify(row)}`),
  )

const imageOf = (container: string) => docker(["inspect", container, "--format", "{{.Config.Image}}"])

/** The compile machine, as docs/COMPILE-MACHINE.md changes it: other files where they are, another image. */
const changeMachine = async (version: typeof old) => {
  for (const name of ["compose.yaml", "seccomp.json"]) {
    cpSync(join(version.files, "compiler", name), join(machine.directory, name))
  }
  await docker(
    [
      ...["compose", "--project-directory", machine.directory, "-p", machine.project],
      ...["up", "--detach", "--wait", "--no-build"],
    ],
    { COMPILER_IMAGE: version.compiler },
  )
  expect(await imageOf(`${machine.project}-compiler-1`)).toBe(version.compiler)
}

/** The app, as docs/OPERATIONS.md changes it. Returns what the database had and has. */
const changeApp = async (files: string, image: string) => {
  const before = await database(stack)
  stack.take(files)
  stack.setImage(image)
  await stack.up()
  expect(await imageOf(`${stack.project}-app-1`)).toBe(image)
  const after = await database(stack)
  expect.soft(lost(before, after), `rows that ${image} lost or changed`).toEqual([])
  return after
}

const open = async (page: Page, { lesson, id }: Draft) => {
  await page.goto(step(lesson, id))
  await live(page)
  await savedFilesAreIn(page)
}

const code = async (page: Page) => (await exercise(page).editor.locator(".cm-line").allTextContents()).join("\n")

const appears = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .waitFor()
    .then(
      () => true,
      () => false,
    )

/** Everything the learner had is on the pages, without signing in again. All that is missing is reported. */
const nothingLost = async (page: Page, done: number, when: string) => {
  await page.goto("/")
  expect(new URL(page.url()).pathname, `${when}: the learner stays signed in`).toBe("/")
  expect.soft(await progress(page), `${when}: progress`).toMatch(new RegExp(`^${done} of 12 steps done\\.`))
  await page.goto(step("values", "two-lines"))
  await live(page)
  const finished = await exercise(page)
    .next.waitFor()
    .then(
      () => true,
      () => false,
    )
  expect.soft(finished, `${when}: the exercise that was done is still done`).toBe(true)
  for (const draft of Object.values(drafts)) {
    await open(page, draft)
    expect.soft(await code(page), `${when}: the draft of ${draft.id}`).toBe(draft.text)
  }
  expect.soft(await appears(page, ".cm-vimStatus"), `${when}: the editor is in Vim mode`).toBe(true)
  await page.goto("/settings")
  await heading(page, "Settings")
  const vim = page.getByRole("switch", { name: "Vim mode" })
  expect.soft(await vim.getAttribute("aria-checked"), `${when}: Vim mode is on in the settings`).toBe("true")
}

/** Goes on: checks what was typed earlier, which a compile machine has not seen. */
const checkDraft = async (page: Page, draft: Draft) => {
  await open(page, draft)
  expect(await code(page), `the draft of ${draft.id}`).toBe(draft.text)
  const { check, status, patiently } = exercise(page)
  await patiently(() => check.click())
  await expect.poll(() => status.innerText()).toBe("All checks passed.")
}

/** The learner's work on the old version. */
const work = async (page: Page) => {
  for (const [index, id] of ["two-lines", "values-quiz"].entries()) {
    await page.goto(step("values", id))
    await live(page)
    await solveStep(page)
    await expect
      .poll(
        async () => (await database(stack)).rows.step_progress?.filter((row) => row.first_completed_at !== null).length,
      )
      .toBe(index + 1)
  }
  for (const draft of Object.values(drafts)) {
    await open(page, draft)
    await exercise(page).write(draft.text)
    await expect
      .poll(async () => {
        const row = (await database(stack)).rows.drafts?.find((row) => row.step_id === draft.id)
        return JSON.parse(String(row?.files_json ?? "{}"))["main.rs"]
      })
      .toBe(draft.text)
  }
  await page.goto("/settings")
  await live(page)
  const vim = page.getByRole("switch", { name: "Vim mode" })
  await vim.click()
  await expect.poll(async () => (await database(stack)).rows.learner_settings?.map((row) => row.vim_mode)).toEqual([1])
}

/** What a new installation of the new version has, to hold the upgraded database against. */
const freshDatabase = async () => {
  const fresh = makeStack({ from: next.files })
  try {
    fresh.setImage(images.next)
    await fresh.up()
    return await database(fresh)
  } finally {
    await fresh.remove()
  }
}

it(`keeps a learner's work from ${old.name} to ${next.name}, and back`, async () => {
  const fresh = await freshDatabase()
  await setUpAdmin(stack)
  const learner = await inviteLearner(stack)
  await work(learner)
  const { migrations } = await database(stack)
  expect(fresh.migrations.slice(0, migrations.length), "the old migrations begin the new list").toEqual(migrations)
  await nothingLost(learner, 2, "before anything changes")

  await stack.compose("run", "--rm", "backup")
  expect(await stack.compose("run", "--rm", "backup", "copies")).toMatch(/app-.*\.sqlite/)

  // The compile machine first: the old app has to work with it.
  await changeMachine(next)
  await checkDraft(learner, drafts.fibonacci)

  const upgraded = await changeApp(next.files, images.next)
  expect(upgraded.migrations).toEqual(fresh.migrations)
  // A released migration that was edited since would show here.
  expect.soft(upgraded.schema, "the upgraded schema is that of a new installation").toEqual(fresh.schema)
  await nothingLost(learner, 3, "after the upgrade")
  // The way in from Home, which only the pages of this checkout are sure to have.
  await goOn(learner, 0)
  await checkDraft(learner, drafts.seconds)

  const back = await changeApp(old.files, images.app)
  expect(back.migrations, "going back undoes no migration").toEqual(upgraded.migrations)
  await nothingLost(learner, 4, "back on the old app")
  await checkDraft(learner, drafts.types)

  await changeMachine(old)
  await open(learner, drafts.kept)
  const { run, output, patiently } = exercise(learner)
  await patiently(() => run.click())
  await expect.poll(() => output.innerText()).toContain("a draft nobody checked")
  await nothingLost(learner, 5, "back on both old images")

  process.stdout.write(`upgrade check: ${migrations.length} migrations before, ${fresh.migrations.length} after\n`)
})
