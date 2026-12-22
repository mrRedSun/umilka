/** Configuration from the environment, checked before anything starts. */
import { Config, Data, Effect, Redacted, Schema } from "effect"

const AppEnv = Config.Literals(["production", "development"], "APP_ENV").pipe(Config.withDefault("production"))

const count = (name: string, minimum: number, fallback: number) =>
  Config.schema(
    Schema.NumberFromString.pipe(Schema.check(Schema.isInt(), Schema.isBetween({ minimum, maximum: 64 }))),
    name,
  ).pipe(Config.withDefault(fallback))

const SocketPath = Config.NonEmptyString("JAIL_SOCKET")

const ServiceVariables = Config.all({
  appEnv: AppEnv,
  jail: Config.Literals(["dev", "nsjail"], "JAIL"),
  socketPath: SocketPath,
  token: Config.Redacted("COMPILER_TOKEN"),
  port: Config.Port("PORT").pipe(Config.withDefault(8080)),
  slots: count("COMPILER_SLOTS", 1, 2),
  queue: count("COMPILER_QUEUE", 0, 16),
})

export class ConfigRefused extends Data.TaggedError("ConfigRefused")<{ readonly message: string }> {}

/** The rules between variables. The dev jail keeps nothing confidential, so production refuses it. */
export const serviceConfig = Effect.gen(function* () {
  const config = yield* ServiceVariables
  if (config.jail === "nsjail") {
    return yield* new ConfigRefused({ message: "JAIL=nsjail: that jail is not built yet (docs/PLAN.md, phase 8)" })
  }
  if (config.appEnv === "production") {
    return yield* new ConfigRefused({ message: "JAIL=dev isolates nothing and is refused with APP_ENV=production" })
  }
  if (Redacted.value(config.token).length < 32) {
    return yield* new ConfigRefused({ message: "COMPILER_TOKEN must be at least 32 characters" })
  }
  return config
})
export type ServiceConfig = Effect.Success<typeof serviceConfig>

/** The dev jail's own process. It takes no token, and refuses to start when it can see one. */
export const jailHostConfig = Effect.gen(function* () {
  const config = yield* Config.all({
    appEnv: AppEnv,
    socketPath: SocketPath,
    token: Config.option(Config.String("COMPILER_TOKEN")),
  })
  if (config.appEnv === "production") {
    return yield* new ConfigRefused({ message: "the dev jail is refused with APP_ENV=production" })
  }
  if (config.token._tag === "Some") {
    return yield* new ConfigRefused({ message: "COMPILER_TOKEN is set in the jail, where compiled code can read it" })
  }
  return { socketPath: config.socketPath }
})
