/** Requests as sent, without a browser: its own headers, and server functions by the ids in the build. */
import { readdirSync, readFileSync, realpathSync } from "node:fs"
import { request } from "node:http"
import { createRequire } from "node:module"
import { join } from "node:path"
import type { TestApp } from "./app.ts"

export interface RawAnswer {
  readonly status: number
  readonly headers: Readonly<Record<string, string | ReadonlyArray<string> | undefined>>
  readonly body: string
}

export const raw = (
  app: TestApp,
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
) =>
  new Promise<RawAnswer>((resolve, reject) => {
    const { host } = new URL(app.server().origin)
    const port = app.port()
    const { method = "GET", headers = {}, body } = options
    const sent = request({ host: "127.0.0.1", port, path, method, headers: { host, ...headers } }, (response) => {
      let text = ""
      response.setEncoding("utf8").on("data", (chunk) => {
        text += chunk
      })
      response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: text }))
    })
    sent.on("error", reject)
    sent.end(body)
  })

/** What our own page sends with every call. */
export const own = { "content-type": "application/json", "x-umilka-request": "1", "sec-fetch-site": "same-origin" }

const root = join(import.meta.dirname, "../..")
const assets = join(root, "apps/web/dist/server/assets")

/** Every server function in the build, by name, with its address. Read from the output, so none is missed. */
export const serverFunctions = (): ReadonlyMap<string, string> =>
  new Map(
    readdirSync(assets).flatMap((file) =>
      [...readFileSync(join(assets, file), "utf8").matchAll(/createServerRpc\(\{\s*id: "(\w+)",\s*name: "(\w+)"/g)].map(
        ([, id, name]): [string, string] => [name ?? "", `/_serverFn/${id}`],
      ),
    ),
  )

/** The library Start writes a call's body with, found where Start finds it. */
const start = realpathSync(join(root, "apps/web/node_modules/@tanstack/react-start"))
const client = realpathSync(join(start, "../start-client-core/package.json"))
const seroval: { readonly toJSON: (value: unknown) => unknown } = createRequire(client)("seroval")

export const bodyOf = (data: unknown): string => JSON.stringify(seroval.toJSON({ data }))
