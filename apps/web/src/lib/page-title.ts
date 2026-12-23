import { brand } from "@workspace/brand"

export const pageTitle = (title?: string): string => (title === undefined ? brand.title : `${title} | ${brand.title}`)
