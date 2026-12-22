/** Files that are not pages: compiled programs, diagrams and licence texts. */
import { getCookie } from "@tanstack/react-start/server"
import { Auth, type Authorized, type Capability, Execution, Learning } from "@workspace/app"
import { brand } from "@workspace/brand"
import { ArtifactId } from "@workspace/domain"
import { Cause, Effect, Exit, Option, Redacted, Schema } from "effect"
import { type AppServices, runtime, SiteFiles } from "./runtime.ts"

const notFound = () => new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } })

const respond = async (
  program: Effect.Effect<Response, never, AppServices>,
  signal: AbortSignal,
): Promise<Response> => {
  const exit = await runtime.runPromiseExit(
    Effect.tapCause(program, (cause) =>
      Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.logError("a download failed", cause),
    ),
    { signal },
  )
  return Exit.isSuccess(exit) ? exit.value : new Response("Something went wrong", { status: 500 })
}

/** 404 for everyone who may not have the file, so nobody learns what exists. */
const authorized = <C extends Capability>(
  capability: C,
  run: (auth: Authorized<C>) => Effect.Effect<Response, never, AppServices>,
) => {
  const session = Option.map(Option.fromNullishOr(getCookie(brand.sessionCookie)), Redacted.make)
  return Auth.use((auth) => auth.authorize(session, capability)).pipe(
    Effect.flatMap(run),
    Effect.catch(() => Effect.succeed(notFound())),
  )
}

/** Named after its content, so what a browser has stored never changes. */
const immutable = "private, max-age=31536000, immutable"

const isArtifactId = Schema.is(ArtifactId)

/** Only programs this learner's own requests compiled: any other id is as unknown as a made-up one. */
export const artifactResponse = (id: string, signal: AbortSignal): Promise<Response> => {
  if (!isArtifactId(id)) return Promise.resolve(notFound())
  return respond(
    authorized("compile", (auth) =>
      Effect.map(
        Execution.use((x) => x.artifact(auth, id)),
        Option.match({
          onNone: notFound,
          onSome: (bytes) =>
            new Response(new Uint8Array(bytes), {
              headers: { "content-type": "application/wasm", "cache-control": immutable },
            }),
        }),
      ),
    ),
    signal,
  )
}

export const diagramResponse = (asset: string, signal: AbortSignal): Promise<Response> =>
  respond(
    authorized("learn", (auth) =>
      Effect.map(
        Learning.use((l) => l.diagram(auth, asset)),
        Option.match({
          onNone: notFound,
          onSome: (svg) =>
            new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": immutable } }),
        }),
      ),
    ),
    signal,
  )

export const licenceResponse = (name: string, signal: AbortSignal): Promise<Response> =>
  respond(
    SiteFiles.use(({ licences }) => {
      const text = licences.get(name)
      return Effect.succeed(
        text === undefined
          ? notFound()
          : new Response(text, {
              headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
            }),
      )
    }),
    signal,
  )
