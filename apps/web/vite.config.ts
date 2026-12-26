/**
 * Web app build. TanStack Start owns SSR, routing and server-function splitting; Tailwind v4
 * through its Vite plugin. server/main.ts serves the output.
 */
import { join } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { loadChangelog } from "./scripts/changelog-file.ts"

/**
 * Puts what CHANGELOG.md says in the place of the module that reads it, so that the build has it and needs no
 * file. A mistake in the file stops the build.
 */
const changelogAsData = (): Plugin => ({
  name: "changelog-as-data",
  load: (id) =>
    id === join(import.meta.dirname, "src/server/changelog.ts")
      ? `export const changelog = ${JSON.stringify(loadChangelog())}`
      : null,
})

export default defineConfig({
  // Every bundled dependency with its licence text, for the credits page. The minifier keeps
  // legal comments (/*! ... */, @license).
  build: {
    license: { fileName: "licences.json" },
    // Inlined files would be data: URLs, which the content security policy refuses.
    assetsInlineLimit: 0,
  },
  // The server's half needs nothing but Node: the image has no node_modules, and every package in it
  // is in the server's licences.json.
  ssr: { noExternal: true },
  plugins: [tailwindcss(), tanstackStart(), viteReact(), changelogAsData()],
})
