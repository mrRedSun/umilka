/**
 * Web app build. TanStack Start owns SSR, routing and server-function splitting; Tailwind v4
 * through its Vite plugin. The production server is the Start Node output, run by the image.
 */
import tailwindcss from "@tailwindcss/vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  server: { port: 3000, strictPort: true },
  plugins: [tailwindcss(), tanstackStart(), viteReact()],
})
