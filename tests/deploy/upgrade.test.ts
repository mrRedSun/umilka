/** To the next version and back on one database, by changing the image in .env. */
import { afterAll, beforeAll, expect, inject, it } from "vitest"
import { docker } from "../support/sandbox.ts"
import { begin, goOn, inviteLearner, progress, setUpAdmin, stepsDone } from "./learner.ts"
import { buildNext } from "./setup.ts"
import { makeStack } from "./stack.ts"

const stack = makeStack()
beforeAll(() => stack.up())
// setup.ts removes it with the others. A release has finished images and nothing in Docker's cache, so there this
// builds the compiler's stages too, for their notices. The limit leaves room for that.
beforeAll(() => buildNext(inject("surroundings").images.next), 900_000)
afterAll(() => stack.remove())

const migrations = async (): Promise<ReadonlyArray<string>> =>
  JSON.parse(
    await stack.inside(`
      import { DatabaseSync } from "node:sqlite"
      const rows = new DatabaseSync("/data/app.sqlite").prepare("SELECT name FROM effect_sql_migrations ORDER BY migration_id").all()
      console.log(JSON.stringify(rows.map(({ name }) => name)))`),
  )

const image = () => docker(["inspect", `${stack.project}-app-1`, "--format", "{{.Config.Image}}"])

it("keeps every step of a learner who works before the upgrade, on it, and after the way back", async () => {
  const { images } = inject("surroundings")
  await setUpAdmin(stack)
  const learner = await inviteLearner(stack)
  await begin(learner, 2)
  const before = await migrations()

  await stack.compose("run", "--rm", "backup")
  stack.configure({ APP_IMAGE: images.next })
  await stack.up()
  expect(await image()).toBe(images.next)
  expect(await migrations()).toEqual([...before, "next"])
  expect(await progress(learner)).toBe(await stepsDone(stack, 2))
  await goOn(learner, 2)

  stack.configure({ APP_IMAGE: images.app })
  await stack.up()
  expect(await image()).toBe(images.app)
  // Its schema stays the newer one: nothing is undone.
  expect(await migrations()).toEqual([...before, "next"])
  expect(await progress(learner)).toBe(await stepsDone(stack, 4))
  await goOn(learner)
  expect(await progress(learner)).toBe(await stepsDone(stack, "first lesson"))
})
