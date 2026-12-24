/**
 * The database's copies, for whoever runs the server. `backup` works while the app runs, `restore`
 * only while it does not.
 */
import { backUp, copies, restore } from "@workspace/infra"
import { Config, Effect, Schema } from "effect"

const usage = `Usage: database <command>

  backup                        copy the database, and keep the newest BACKUP_KEEP copies
  copies                        list the copies, the newest first
  restore <copy> [--replace]    put a copy back: a name from the list, or latest.
                                --replace sets the current database aside, next to the restored one

Needs DATA_DIR and BACKUP_DIR.
`

const say = (text: string) => Effect.sync(() => void process.stdout.write(`${text}\n`))

const main = Effect.gen(function* () {
  const places = yield* Config.all({
    dataDir: Config.NonEmptyString("DATA_DIR"),
    backupDir: Config.NonEmptyString("BACKUP_DIR"),
  })
  const [command, copy, flag, ...rest] = process.argv.slice(2)
  if (command === "backup" && copy === undefined) {
    const keep = yield* Config.schema(
      Schema.NumberFromString.pipe(Schema.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 1000 }))),
      "BACKUP_KEEP",
    ).pipe(Config.withDefault(14))
    const { name, bytes, removed } = yield* backUp({ ...places, keep })
    return yield* say(`${name}: ${bytes} bytes, checked. Older copies removed: ${removed.join(", ") || "none"}`)
  }
  if (command === "copies" && copy === undefined) return yield* say((yield* copies(places.backupDir)).join("\n"))
  if (command === "restore" && copy !== undefined && rest.length === 0 && (flag ?? "--replace") === "--replace") {
    const { name, aside } = yield* restore({ ...places, copy, replace: flag !== undefined })
    return yield* say(`${name} is restored.${aside === null ? "" : ` The database before it is ${aside}`}`)
  }
  return yield* Effect.fail(new Error(usage))
})

await Effect.runPromise(main).catch((cause: unknown) => {
  process.stderr.write(`${cause instanceof Error ? cause.message : String(cause)}\n`)
  process.exitCode = 1
})
