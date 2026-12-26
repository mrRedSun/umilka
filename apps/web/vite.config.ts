/**
 * Web app build. TanStack Start owns SSR, routing and server-function splitting; Tailwind v4
 * through its Vite plugin. server/main.ts serves the output.
 */
import tailwindcss from "@tailwindcss/vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { changelogPath, loadChangelog } from "./scripts/changelog-file.ts"

/** The versions of umilka and what is new in them, as data. A mistake in the file stops the build. */
const changelog = (): Plugin => ({
  name: "changelog",
  resolveId: (id) => (id === "virtual:changelog" ? `\0${id}` : null),
  load(id) {
    if (id !== "\0virtual:changelog") return null
    this.addWatchFile(changelogPath)
    return `export const changelog = ${JSON.stringify(loadChangelog())}`
  },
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
  plugins: [tailwindcss(), tanstackStart(), viteReact(), changelog()],
})
