/**
 * The two places the brand shows. The logo is still being drawn: put its files next to this one
 * and change this file only.
 */
import { brand } from "@workspace/brand"

/** Text for now. A drawn logo keeps the name as its accessible name. */
export const Logo = () => brand.title

/** `import icon from "./favicon.svg?url"`, then `{ rel: "icon", type: "image/svg+xml", href: icon }`. */
export const favicon: { readonly rel: "icon"; readonly type: string; readonly href: string } | null = null
