/** What came of the last thing done in a part of a page, until something else is done there. */
import { Notice } from "./notice.tsx"

export type Said = { readonly tone: "plain" | "problem"; readonly words: string } | null

export const SaidNotice = ({ said }: { readonly said: Said }) =>
  said !== null && (
    <div className="settle mb-6 max-w-2xl">
      <Notice tone={said.tone}>{said.words}</Notice>
    </div>
  )
