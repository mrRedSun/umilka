/** The gallery in the browser: it takes over the server's HTML, as the app does. */
import { hydrateRoot } from "react-dom/client"
import "../../src/styles.css"
import { Gallery } from "./gallery.tsx"

const root = document.getElementById("root")
if (root === null) throw new Error("no #root")
hydrateRoot(root, <Gallery />, {
  onRecoverableError: (error) => {
    throw error
  },
})
