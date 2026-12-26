/**
 * Technology registry (server facet): the grammar that colours a picture of code. It stays out of the
 * browser. `contracts.test.ts` holds it to the same ids as technologies.ts.
 */
import type { highlightCode } from "@lezer/highlight"
import type { TechnologyId } from "@workspace/domain"
import { parser as rust } from "@workspace/tech-rust/parser"

export interface CodeParser {
  readonly parse: (code: string) => Parameters<typeof highlightCode>[1]
}

const parsers: Readonly<Record<string, CodeParser>> = { rust }

export const parserIds: ReadonlyArray<string> = Object.keys(parsers)

export const parserOf = (id: TechnologyId): CodeParser | undefined => parsers[id]
