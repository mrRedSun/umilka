/**
 * `pnpm accounts`: what whoever runs the server does without signing in. It works on the server's own
 * database, also while the app runs, and prints a link once.
 */
import { existsSync } from "node:fs"
import { AccountsOwner, AccountsOwnerLive, NotFound } from "@workspace/app"
import { AccountCryptoLive, AccountStoreSql, AuditLogSql, databaseFile, sqlLayer } from "@workspace/infra"
import { Config, Effect, Layer, Redacted } from "effect"

const usage = `Usage: accounts <command>

  invite [--admin]        a link that makes one account, for 7 days
  reset <username>        a link that sets a new password, for 1 hour
  remove-totp <username>  turn off the authenticator app of somebody who has lost it
  disable <username>      sign them out everywhere and keep them out
  enable <username>       let them in again

Needs DATA_DIR and PUBLIC_ORIGIN, as the app has them.
`

const say = (text: string) => Effect.sync(() => void process.stdout.write(`${text}\n`))
const link = (what: string, url: Redacted.Redacted<URL>) =>
  say(
    `${what}\nIt works once. It is not shown again, so send it over a channel you trust.\n\n${Redacted.value(url).href}`,
  )

const run = ([command, name, ...rest]: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const owner = yield* AccountsOwner
    if (command === "invite" && rest.length === 0 && (name === undefined || name === "--admin")) {
      const role = name === undefined ? "user" : "admin"
      return yield* link(
        `Invite for ${role === "admin" ? "an admin" : "a learner"}, for 7 days.`,
        yield* owner.invite(role),
      )
    }
    if (name === undefined || rest.length > 0) return false
    switch (command) {
      case "reset":
        return yield* link(`Password reset for ${name}, for 1 hour.`, yield* owner.reset(name))
      case "remove-totp":
        yield* owner.removeTotp(name)
        return yield* say(`${name} signs in with the password alone.`)
      case "disable":
        yield* owner.setDisabled(name, true)
        return yield* say(`${name} is signed out everywhere and cannot sign in.`)
      case "enable":
        yield* owner.setDisabled(name, false)
        return yield* say(`${name} can sign in.`)
      default:
        return false
    }
  })

const main = Effect.gen(function* () {
  const args = process.argv.slice(2)
  const { dataDir, publicOrigin } = yield* Config.all({
    dataDir: Config.NonEmptyString("DATA_DIR"),
    publicOrigin: Config.URL("PUBLIC_ORIGIN"),
  })
  const filename = databaseFile(dataDir)
  // Opening it would make an empty one, and links into that lead nowhere.
  if (!existsSync(filename))
    return yield* Effect.fail(new Error(`no database at ${filename}: start the app once first`))
  // This command never touches a TOTP secret's content, so it needs no SECRET_KEY.
  const Store = Layer.mergeAll(AccountStoreSql(Redacted.make("")), AuditLogSql).pipe(Layer.provide(sqlLayer(filename)))
  const Owner = AccountsOwnerLive({ publicOrigin }).pipe(Layer.provide(Store), Layer.provide(AccountCryptoLive))
  const understood = yield* Effect.provide(run(args), Owner)
  if (understood === false) return yield* Effect.fail(new Error(usage))
})

await Effect.runPromise(main).catch((cause: unknown) => {
  const message = cause instanceof Error ? cause.message : String(cause)
  process.stderr.write(`${cause instanceof NotFound ? "There is no account with that name." : message}\n`)
  process.exitCode = 1
})
