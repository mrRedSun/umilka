/**
 * Web app build. TanStack Start owns SSR, routing and server-function splitting; Tailwind v4
 * through its Vite plugin. server/main.ts serves the output.
 */
import tailwindcss from "@tailwindcss/vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  // Every bundled dependency with its licence text, for the credits page. The minifier keeps
  // legal comments (/*! ... */, @license).
  build: {
    license: { fileName: "licences.json" },
    // Inlined files would be data: URLs, which the content security policy refuses.
    assetsInlineLimit: 0,
  },
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
})
