/**
 * `pnpm feedback`: what learners say is wrong with the steps, for whoever maintains the courses. It works on
 * the server's own database, also while the app runs.
 */
import { existsSync } from "node:fs"
import { FeedbackOwner, FeedbackOwnerLive } from "@workspace/app/feedback"
import { CatalogFromBundles, databaseFile, FeedbackStoreSql, sqlLayer } from "@workspace/infra"
import { Config, Effect, Layer } from "effect"
import { technologies } from "../src/technologies.ts"
import { type Command, forTerminal, listJson, listWords, parseCommand, showWords, usage } from "./feedback-words.ts"

const say = (text: string) => Effect.sync(() => void process.stdout.write(`${forTerminal(text)}\n`))
const refuse = (why: string) => Effect.fail(new Error(why))

const run = (command: Exclude<Command, { _tag: "Help" | "NotUnderstood" }>) =>
  Effect.gen(function* () {
    const owner = yield* FeedbackOwner
    switch (command._tag) {
      case "List": {
        const { open, courseId, json } = command
        const entries = yield* owner.list(command)
        if (json) return yield* say(listJson(entries))
        const what = open === "only" ? "open feedback" : "feedback"
        if (entries.length === 0) return yield* say(`No ${what}${courseId === null ? "" : ` on ${courseId}`}.`)
        return yield* say(`${listWords(entries)}\n\n${entries.length} in all. More about one: show <id>`)
      }
      case "Show":
        return yield* say(showWords(yield* owner.show(command.id)))
      case "Done":
        yield* owner.markDone(command.ids, command.note)
        return yield* say(`Done: ${command.ids.join(", ")}`)
      case "Reopen":
        yield* owner.reopen(command.ids)
        return yield* say(`Open again: ${command.ids.join(", ")}`)
    }
  })

const main = Effect.gen(function* () {
  const command = parseCommand(process.argv.slice(2))
  if (command._tag === "Help") return yield* say(usage)
  if (command._tag === "NotUnderstood") return yield* refuse(`${command.why}\n\n${usage}`)
  const { dataDir, catalogDir } = yield* Config.all({
    dataDir: Config.NonEmptyString("DATA_DIR"),
    catalogDir: Config.NonEmptyString("CATALOG_DIR").pipe(Config.withDefault("/app/catalog")),
  })
  const filename = databaseFile(dataDir)
  // Opening it would make an empty one.
  if (!existsSync(filename)) return yield* refuse(`no database at ${filename}: start the app once first`)
  const Ports = Layer.mergeAll(
    FeedbackStoreSql.pipe(Layer.provide(sqlLayer(filename))),
    CatalogFromBundles(catalogDir, technologies),
  )
  yield* run(command).pipe(
    Effect.provide(FeedbackOwnerLive.pipe(Layer.provide(Ports))),
    Effect.catchTag("NoSuchFeedback", ({ ids }) =>
      refuse(`There is no feedback with the number ${ids.join(", ")}. Nothing was changed.`),
    ),
  )
})

// `list | head` closes the pipe before everything is written.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code !== "EPIPE") throw error
  process.exit()
})

await Effect.runPromise(main).catch((cause: unknown) => {
  process.stderr.write(`${forTerminal(cause instanceof Error ? cause.message : String(cause))}\n`)
  process.exitCode = 1
})
