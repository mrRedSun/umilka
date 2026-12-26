/** What's new: public. Every version with its day and what a learner could notice in it, from CHANGELOG.md. */

import { createFileRoute } from "@tanstack/react-router"
import { loadAnswer } from "../account/visitor.ts"
import { SectionedPage } from "../components/sectioned-page.tsx"
import { pageTitle } from "../lib/page-title.ts"
import { GetChanges } from "../server/changes-contract.ts"
import { getChanges } from "../server/changes-functions.ts"

export const Route = createFileRoute("/changes")({
  loader: loadAnswer(getChanges, GetChanges),
  head: () => ({ meta: [{ title: pageTitle("What's new") }] }),
  component: Changes,
})

function Changes() {
  return (
    <SectionedPage
      title="What's new"
      sections={Route.useLoaderData().map(({ entries, ...version }) => ({
        ...version,
        content: (
          <ul className="max-w-prose list-disc space-y-2 pl-5">
            {entries.map((entry) => (
              <li key={entry}>{entry}</li>
            ))}
          </ul>
        ),
      }))}
    />
  )
}
