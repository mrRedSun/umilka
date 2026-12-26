/** Configuration from the environment and the files it names, checked before anything starts. */
import { readFileSync } from "node:fs"
import { createSecureContext } from "node:tls"
import type { SandboxFault } from "@workspace/compiler-protocol"
import { Config, Data, Effect, Option, Redacted, Schema } from "effect"
import type { Tls } from "./http.ts"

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
  token: Config.option(Config.Redacted("COMPILER_TOKEN")),
  tokenFile: Config.option(Config.String("COMPILER_TOKEN_FILE")),
  certFile: Config.option(Config.String("TLS_CERT_FILE")),
  keyFile: Config.option(Config.String("TLS_KEY_FILE")),
  /** Listens on this Unix socket instead of a port. */
  socket: Config.option(Config.String("COMPILER_SOCKET")),
  port: Config.Port("PORT").pipe(Config.withDefault(8080)),
  slots: count("COMPILER_SLOTS", 1, 2),
  /** None: the app has the queue. For whoever asks a worker without one, such as several apps in a test. */
  queue: count("COMPILER_QUEUE", 0, 0),
})

export class ConfigRefused extends Data.TaggedError("ConfigRefused")<{ readonly message: string }> {}

/** A jail that cannot work, as a reason not to start. */
export const orRefuseToStart = <A, R>(ready: Effect.Effect<A, SandboxFault, R>): Effect.Effect<A, ConfigRefused, R> =>
  Effect.mapError(ready, ({ detail }) => new ConfigRefused({ message: detail }))

/** What is wrong with the variables themselves, before a file is opened. */
const refusals = (variables: Config.Success<typeof ServiceVariables>) => {
  const { appEnv, jail, socket, token, tokenFile, certFile, keyFile } = variables
  const production = appEnv === "production"
  const problems: Array<string> = []
  const need = (name: string, value: Option.Option<unknown>, needed: boolean) => {
    if (needed && Option.isNone(value)) problems.push(`${name} is required`)
  }
  // The dev jail keeps nothing confidential.
  if (production && jail === "dev") {
    problems.push("JAIL=dev isolates nothing and is refused with APP_ENV=production")
  }
  if (Option.isSome(socket)) {
    const useless: ReadonlyArray<Option.Option<unknown>> = [token, tokenFile, certFile, keyFile]
    // Whoever gives it one believes that it is asked for.
    if (useless.some(Option.isSome)) {
      problems.push("COMPILER_SOCKET takes no token and no certificate: whoever may open the socket may compile")
    }
    return problems
  }
  if (production && Option.isSome(token)) {
    problems.push("COMPILER_TOKEN is refused with APP_ENV=production, because docker inspect shows it")
  } else if (Option.isSome(token) && Option.isSome(tokenFile)) {
    problems.push("COMPILER_TOKEN and COMPILER_TOKEN_FILE exclude each other")
  }
  need("COMPILER_TOKEN_FILE", tokenFile, production)
  need("COMPILER_TOKEN", token, !production && Option.isNone(tokenFile))
  need("TLS_CERT_FILE", certFile, production || Option.isSome(keyFile))
  need("TLS_KEY_FILE", keyFile, production || Option.isSome(certFile))
  return problems
}

/** The message leaves the path out: somebody may have put the secret itself where its path belongs. */
const contentOf = (name: string, path: string) =>
  Effect.try({
    try: () => readFileSync(path, "utf8").trim(),
    catch: (cause) => {
      const code = cause instanceof Error && "code" in cause ? cause.code : "unknown error"
      return new ConfigRefused({ message: `${name} names a file that this user cannot read (${code})` })
    },
  })

const readTls = Effect.fnUntraced(function* (certFile: string, keyFile: string) {
  const cert = yield* contentOf("TLS_CERT_FILE", certFile)
  const key = yield* contentOf("TLS_KEY_FILE", keyFile)
  yield* Effect.try({
    try: () => createSecureContext({ cert, key }),
    // Without the cause: what is in these files belongs in no log.
    catch: () =>
      new ConfigRefused({ message: "TLS_CERT_FILE and TLS_KEY_FILE are not a certificate and its key in PEM" }),
  })
  return { cert, key: Redacted.make(key) } satisfies Tls
})

/**
 * Fails with every broken rule at once. In production the token and the key come from files alone. Only on a
 * Unix socket is there no token: no other machine gets there, and the file system says who does.
 */
export const serviceConfig = Effect.gen(function* () {
  const variables = yield* ServiceVariables
  const problems = refusals(variables)
  if (problems.length > 0) return yield* new ConfigRefused({ message: problems.join("; ") })
  const { token: given, tokenFile, certFile, keyFile, socket, port, ...config } = variables
  if (Option.isSome(socket)) return { ...config, listen: { path: socket.value }, token: undefined, tls: undefined }

  const token = Option.isSome(tokenFile)
    ? yield* contentOf("COMPILER_TOKEN_FILE", tokenFile.value)
    : Redacted.value(Option.getOrThrow(given))
  // Two lines or a space would never match what a client can send.
  if (!/^[\x21-\x7e]{32,}$/.test(token)) {
    const name = Option.isSome(tokenFile) ? "the token in COMPILER_TOKEN_FILE" : "COMPILER_TOKEN"
    return yield* new ConfigRefused({ message: `${name} must be at least 32 characters, with no space between them` })
  }
  const tls =
    Option.isSome(certFile) && Option.isSome(keyFile) ? yield* readTls(certFile.value, keyFile.value) : undefined
  return { ...config, listen: { port }, token: Redacted.make(token), tls }
})
export type ServiceConfig = Effect.Success<typeof serviceConfig>

/** What belongs to the service alone. */
const secrets = ["COMPILER_TOKEN", "COMPILER_TOKEN_FILE", "TLS_KEY_FILE"]

/** The jail's own process. It takes no secret, and refuses to start when it can see one. */
export const jailHostConfig = Effect.fnUntraced(function* (kind: ServiceConfig["jail"]) {
  const config = yield* Config.all({
    appEnv: AppEnv,
    socketPath: SocketPath,
    secrets: Config.all(secrets.map((name) => Config.option(Config.String(name)))),
  })
  if (kind === "dev" && config.appEnv === "production") {
    return yield* new ConfigRefused({ message: "the dev jail is refused with APP_ENV=production" })
  }
  const seen = secrets.filter((_, i) => Option.isSome(config.secrets[i] ?? Option.none()))
  if (seen.length > 0) {
    return yield* new ConfigRefused({
      message: `${seen.join(" and ")} is set in the jail, where compiled code can read it`,
    })
  }
  return { socketPath: config.socketPath }
})
