/**
 * /sign-in?to=<path>: the password, then the code when the account wants one; or the identity provider,
 * which leads back here with `problem` when it came to nothing.
 */
import { createFileRoute, redirect } from "@tanstack/react-router"
import type { SignOnProblem } from "@workspace/app"
import { Redacted } from "effect"
import { useState } from "react"
import { enter } from "../account/enter.ts"
import { Entrance } from "../account/entrance.tsx"
import { SignOn } from "../account/sign-on.tsx"
import { needAccounts } from "../account/visitor.ts"
import { generalWords, signOnProblem, signOnWords, wrongCode } from "../account/words.ts"
import { Field, Form, type Problems } from "../components/form.tsx"
import { Notice } from "../components/notice.tsx"
import { Button } from "../components/ui/button.tsx"
import { pageTitle } from "../lib/page-title.ts"
import { returnPath } from "../lib/return-path.ts"
import { useVisitor } from "../lib/visitor.ts"
import { signIn } from "../server/account-functions.ts"
import { call } from "../server/call.ts"
import { SignIn } from "../server/contracts.ts"

interface SignInSearch {
  readonly to?: string
  readonly problem?: SignOnProblem
  /** Somebody has just signed out here (account/sign-out.ts). */
  readonly left?: true
}

export const Route = createFileRoute("/sign-in")({
  validateSearch: ({ to, problem, left }: Record<string, unknown>): SignInSearch => {
    const path = returnPath(to)
    const known = signOnProblem(problem)
    return {
      ...(path === "/" ? {} : { to: path }),
      ...(known === undefined ? {} : { problem: known }),
      ...(left === true ? { left } : {}),
    }
  },
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, abortController }) => {
    const { learner } = await needAccounts({ abortController })
    // A new page, because the one that led here may still hold somebody else's code (account/enter.ts).
    // With something to say, the page stays: whoever is signed in tried to sign in as somebody else.
    if (learner !== null && deps.problem === undefined)
      throw redirect({ href: returnPath(deps.to), reloadDocument: true })
  },
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Sign in") }] }),
  component: SignInPage,
})

interface Given {
  readonly username: string
  readonly password: Redacted.Redacted<string>
}

function SignInPage() {
  const { to, problem, left } = Route.useSearch()
  const { passwords, signOn } = useVisitor()
  /** What was right, while the code is asked for. In memory only. */
  const [given, setGiven] = useState<Given | null>(null)

  const attempt = async (input: Given, totp: string | null, refused: Problems): Promise<Problems | null> => {
    const result = await call(signIn, SignIn, { ...input, totp })
    if (!result.ok) {
      return result.error._tag === "SignInFailed" ? refused : { form: generalWords(result.error) }
    }
    if (result.value === "signed-in") return enter(returnPath(to))
    setGiven(input)
    return null
  }

  if (given !== null) {
    return (
      <Entrance>
        <div key="code" className="settle">
          <h1>Enter your code</h1>
          <p className="mt-3">Your authenticator app shows it, with six digits.</p>
          <Form
            submit="Sign in"
            send={(value) => attempt(given, value("code"), { code: wrongCode })}
            more={
              <Button variant="quiet" onClick={() => setGiven(null)}>
                Back
              </Button>
            }
          >
            <Field name="code" label="Code" autoComplete="one-time-code" inputMode="numeric" autoFocus />
          </Form>
        </div>
      </Entrance>
    )
  }
  return (
    <Entrance>
      <h1>Sign in</h1>
      {problem !== undefined && (
        <Notice tone="problem" className="mt-6">
          {signOnWords(problem)}
        </Notice>
      )}
      {left && problem === undefined && <Notice className="mt-6">You are signed out.</Notice>}
      {passwords && (
        <Form
          key="password"
          submit="Sign in"
          send={(value) => {
            const [username, password] = [value("username"), value("password")]
            const wrong = "That username and password do not match. Check both and try again."
            // What no account can have is not worth asking about, and the answer is the same.
            if (username.length > 256 || password.length > 256) return Promise.resolve({ password: wrong })
            return attempt({ username, password: Redacted.make(password) }, null, { password: wrong })
          }}
        >
          {/* What went wrong is read first. */}
          <Field name="username" label="Username" autoComplete="username" autoFocus={problem === undefined} />
          <Field name="password" label="Password" type="password" autoComplete="current-password" />
        </Form>
      )}
      {passwords && signOn !== null && <Or />}
      {signOn !== null && <SignOn label={signOn} to={returnPath(to)} variant={passwords ? "outline" : "primary"} />}
      <p className="mt-8 text-muted-foreground">
        {passwords ? "Forgot your password, or have no account?" : "Have no account?"} Ask whoever runs this site for a
        link.
      </p>
    </Entrance>
  )
}

const Or = () => (
  <p className="my-6 flex items-center gap-4 text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
    or
  </p>
)
