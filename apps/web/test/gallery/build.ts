/** The gallery as the app's build and its server would make it: HTML, one script and one stylesheet. */
import tailwindcss from "@tailwindcss/vite"
import viteReact from "@vitejs/plugin-react"
import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { build } from "vite"
import { Gallery } from "./gallery.tsx"

/** Vite and React build their development halves when the caller, a test runner say, set another mode. */
const inProduction = async <A>(work: () => Promise<A>): Promise<A> => {
  const before = process.env.NODE_ENV
  process.env.NODE_ENV = "production"
  try {
    return await work()
  } finally {
    process.env.NODE_ENV = before
  }
}

export const buildGallery = async () => {
  const result = await inProduction(() =>
    build({
      configFile: false,
      logLevel: "error",
      root: new URL("../..", import.meta.url).pathname,
      plugins: [tailwindcss(), viteReact()],
      build: {
        write: false,
        assetsInlineLimit: 0,
        rolldownOptions: { input: new URL("client.tsx", import.meta.url).pathname },
      },
    }),
  )
  const outputs = [result].flat().flatMap((each) => ("output" in each ? each.output : []))
  const files = new Map<string, string | Uint8Array>(
    outputs.map((each) => [`/${each.fileName}`, each.type === "chunk" ? each.code : each.source]),
  )
  const named = (extension: string) => {
    const [found, ...more] = [...files.keys()].filter((name) => name.endsWith(extension))
    if (found === undefined || more.length > 0) throw new Error(`not one ${extension} file`)
    return found
  }
  return { html: renderToString(createElement(Gallery)), files, script: named(".js"), styles: named(".css") }
}
