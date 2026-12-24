/** /settings: how the editor behaves and, with accounts, the learner's password, second step and sessions. */
import { createFileRoute } from "@tanstack/react-router"
import type { SignOnProblem } from "@workspace/app"
import { Password, Sessions, SignOnLinks, TwoSteps } from "../account/sections.tsx"
import { toSignIn } from "../account/visitor.ts"
import { signOnProblem, signOnWords } from "../account/words.ts"
import { Notice } from "../components/notice.tsx"
import { Section } from "../components/section.tsx"
import { Page } from "../components/shell.tsx"
import { Switch } from "../components/switch.tsx"
import { Button } from "../components/ui/button.tsx"
import { EditorKeys } from "../editor/editor-keys.tsx"
import { useVimSetting } from "../editor/vim-setting.ts"
import { pageTitle } from "../lib/page-title.ts"
import { useVisitor } from "../lib/visitor.ts"
import { getAccount } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { GetAccount, GetEditorSettings } from "../server/contracts.ts"
import { getEditorSettings } from "../server/functions.ts"

export const Route = createFileRoute("/settings")({
  /** What came of linking, when nothing did. */
  validateSearch: ({ problem }: Record<string, unknown>): { problem?: SignOnProblem } => {
    const known = signOnProblem(problem)
    return known === undefined ? {} : { problem: known }
  },
  loader: async ({ location, abortController: { signal } }) => {
    const [editor, account] = await Promise.all([
      call(getEditorSettings, GetEditorSettings, {}, { signal }),
      call(getAccount, GetAccount, {}, { signal }),
    ])
    if (editor.ok && account.ok) return { editor: editor.value, account: account.value }
    // The development learner has no account to look after.
    if (editor.ok && !account.ok && account.error._tag === "Forbidden") return { editor: editor.value, account: null }
    for (const result of [editor, account]) {
      if (!result.ok && result.error._tag === "Unauthenticated") throw toSignIn(location)
    }
    throw new Error("the settings could not be loaded")
  },
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Settings") }] }),
  component: Settings,
})

function Settings() {
  const { editor, account } = Route.useLoaderData()
  const { problem } = Route.useSearch()
  const { signOn } = useVisitor()
  return (
    <Page>
      <h1 className="font-semibold text-3xl">Settings</h1>
      {problem !== undefined && (
        <Notice tone="problem" className="mt-6 max-w-md">
          {signOnWords(problem)}
        </Notice>
      )}
      {account !== null && (
        <p className="mt-3">
          {account.displayName}, signed in as <strong className="font-semibold">{account.username}</strong>.
        </p>
      )}
      <Editor vimMode={editor.vimMode} />
      {account !== null && (
        <>
          <Sessions others={account.otherSessions} />
          {(signOn !== null || account.identities.length > 0) && (
            <SignOnLinks label={signOn} identities={account.identities} />
          )}
          {account.password && (
            <>
              <Password username={account.username} />
              <TwoSteps on={account.totp} />
            </>
          )}
        </>
      )}
    </Page>
  )
}

const Editor = ({ vimMode }: { readonly vimMode: boolean }) => {
  const { wanted, unsaved, save } = useVimSetting(vimMode)
  return (
    <Section title="Editor">
      <p className="mt-2">Vim mode works like Neovim: commands, motions, registers and macros.</p>
      <div className="mt-3">
        <Switch label="Vim mode" on={wanted} onChange={save} />
      </div>
      {unsaved && (
        <Notice tone="problem" className="mt-3">
          This was not saved. It holds only in the pages you have open.{" "}
          <Button variant="quiet" size="inline" onClick={() => save(wanted)}>
            Save it again
          </Button>
        </Notice>
      )}
      <h3 className="mt-6 font-semibold">{wanted ? "Keys in Vim mode" : "Keys in the editor"}</h3>
      <EditorKeys vim={wanted} />
    </Section>
  )
}
