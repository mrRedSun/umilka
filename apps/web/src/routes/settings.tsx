/** /settings: how the editor behaves and, with accounts, the learner's password, second step and sessions. */
import { createFileRoute } from "@tanstack/react-router"
import type { SignOnProblem } from "@workspace/app"
import { Password, Sessions, SignOnLinks } from "../account/sections.tsx"
import { TwoSteps } from "../account/two-steps.tsx"
import { toSignIn } from "../account/visitor.ts"
import { signOnProblem, signOnWords } from "../account/words.ts"
import { Notice } from "../components/notice.tsx"
import { type PageSection, SectionedPage } from "../components/sectioned-page.tsx"
import { Button } from "../components/ui/button.tsx"
import { Switch } from "../components/ui/switch.tsx"
import { EditorKeys, keysTitle } from "../editor/editor-keys.tsx"
import { useVimSetting } from "../editor/vim-setting.ts"
import { pageTitle } from "../lib/page-title.ts"
import { useVisitor } from "../lib/visitor.ts"
import { usePageActions } from "../palette/page-actions.ts"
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
  const vim = useVimSetting(editor.vimMode)
  const sections: ReadonlyArray<PageSection> = [
    {
      id: "editor",
      title: "Editor",
      about: "Vim mode works like Neovim: commands, motions, registers and macros. It holds on every device you use.",
      content: <Editor {...vim} />,
    },
    ...(account === null ? [] : accountSections(account, signOn)),
  ]
  return (
    <SectionedPage
      title="Settings"
      sections={sections}
      intro={
        <>
          {account !== null && (
            <>
              <p className="wrap-anywhere mt-2">
                {account.displayName}, signed in as <strong>{account.username}</strong>.
              </p>
              <p className="mt-2 text-muted-foreground">
                Admins can see which courses you have joined and how far you are in them. Feedback you send on a step is
                read by the people who run this server, with the code that was on your screen.
              </p>
            </>
          )}
          {problem !== undefined && (
            <Notice tone="problem" className="mt-6 max-w-2xl">
              {signOnWords(problem)}
            </Notice>
          )}
        </>
      }
    />
  )
}

type Account = NonNullable<ReturnType<typeof Route.useLoaderData>["account"]>

const accountSections = (account: Account, signOn: string | null): ReadonlyArray<PageSection> => [
  {
    id: "sessions",
    title: "Where you are signed in",
    about: "Used somebody else's computer, or lost one? Sign out everywhere else.",
    content: <Sessions others={account.otherSessions} />,
  },
  ...(signOn === null && account.identities.length === 0
    ? []
    : [
        {
          id: "single-sign-on",
          title: "Single sign-on",
          about: signOn === null ? undefined : `With your ${signOn} account linked, you sign in here with it.`,
          content: <SignOnLinks label={signOn} identities={account.identities} />,
        },
      ]),
  ...(account.password
    ? [
        {
          id: "password",
          title: "Password",
          about: "Changing it signs out every other browser.",
          content: <Password username={account.username} />,
        },
        {
          id: "two-steps",
          title: "Two-step sign-in",
          about: "With an authenticator app, somebody who learns your password still cannot sign in.",
          content: <TwoSteps on={account.totp} />,
        },
      ]
    : []),
]

const Editor = ({ wanted, unsaved, save }: ReturnType<typeof useVimSetting>) => {
  usePageActions([{ title: wanted ? "Turn off Vim mode" : "Turn on Vim mode", run: () => save(!wanted) }])
  return (
    <>
      <Switch label="Vim mode" on={wanted} onChange={save} />
      {unsaved && (
        <Notice tone="problem" className="mt-3 max-w-2xl">
          This was not saved. It holds only in the pages you have open.{" "}
          <Button variant="quiet" size="inline" onClick={() => save(wanted)}>
            Save it again
          </Button>
        </Notice>
      )}
      <h3 className="mt-6">{keysTitle(wanted)}</h3>
      <EditorKeys vim={wanted} />
    </>
  )
}
