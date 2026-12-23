/** /settings: how the editor behaves and, with accounts, the learner's password, second step and sessions. */
import { createFileRoute, Link, useRouter } from "@tanstack/react-router"
import { Password, Sessions, TwoSteps } from "../account/sections.tsx"
import { SsoIdentities, ssoSearch } from "../account/sso.tsx"
import { toSignIn } from "../account/visitor.ts"
import { Notice } from "../components/notice.tsx"
import { Section } from "../components/section.tsx"
import { Page } from "../components/shell.tsx"
import { Switch } from "../components/switch.tsx"
import { Button } from "../components/ui/button.tsx"
import { EditorKeys } from "../editor/editor-keys.tsx"
import { useVimSetting } from "../editor/vim-setting.ts"
import { pageTitle } from "../lib/page-title.ts"
import { useVisitor } from "../lib/visitor.ts"
import { getAccount, getIdentities } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { GetAccount, GetEditorSettings, GetIdentities } from "../server/contracts.ts"
import { getEditorSettings } from "../server/functions.ts"

export const Route = createFileRoute("/settings")({
  validateSearch: ({ sso }: Record<string, unknown>) => ssoSearch(sso),
  loader: async ({ location }) => {
    const [editor, account, identities] = await Promise.all([
      call(getEditorSettings, GetEditorSettings, {}),
      call(getAccount, GetAccount, {}),
      call(getIdentities, GetIdentities, {}),
    ])
    // Without single sign-on there are none to show, and no section for them.
    const linked = identities.ok ? identities.value : null
    if (editor.ok && account.ok) return { editor: editor.value, account: account.value, identities: linked }
    // The development learner has no account to look after.
    if (editor.ok && !account.ok && account.error._tag === "Forbidden") {
      return { editor: editor.value, account: null, identities: null }
    }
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
  const { editor, account, identities } = Route.useLoaderData()
  const { sso: came } = Route.useSearch()
  const { sso } = useVisitor()
  const router = useRouter()
  return (
    <Page>
      <h1 className="font-semibold text-3xl">Settings</h1>
      {account !== null && (
        <p className="mt-3">
          {account.displayName}, signed in as <strong className="font-semibold">{account.username}</strong>.
        </p>
      )}
      <Editor vimMode={editor.vimMode} />
      {account !== null && (
        <>
          <Sessions others={account.otherSessions} />
          {account.password && <Password username={account.username} />}
          {account.password && <TwoSteps on={account.totp} />}
          {sso !== null && identities !== null && (
            <SsoIdentities
              label={sso.label}
              identities={identities}
              said={came ?? null}
              onChange={() => router.invalidate()}
            />
          )}
          {account.admin && (
            <Section title="Administration">
              <p className="mt-2">
                <Link to="/admin" className="link">
                  Invite people and look after accounts
                </Link>
              </p>
            </Section>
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
