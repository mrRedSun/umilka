import { brand } from "@workspace/brand"

export const pageTitle = (title?: string): string => (title === undefined ? brand.title : `${title} | ${brand.title}`)

/** The `head` of a route whose title is always the same. */
export const titled = (title: string) => () => ({ meta: [{ title: pageTitle(title) }] })
