/** What the admin pages share: the way between them, and what came of the last thing done. */
import { Link } from "@tanstack/react-router"
import { Redacted } from "effect"
import { X } from "lucide-react"
import { type ReactNode, useState } from "react"
import { Notice } from "../components/notice.tsx"
import { FullPage } from "../components/shell.tsx"
import { State } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import type { FreshLink, Outcome } from "./use-actions.ts"

export const AdminPage = ({
  title,
  about,
  outcome = null,
  onClose,
  children,
}: {
  readonly title: string
  /** Under the title: what one has to know to read the page. */
  readonly about?: ReactNode
  readonly outcome?: Outcome | null
  /** The outcome has been read. */
  readonly onClose?: () => void
  readonly children: ReactNode
}) => (
  <FullPage>
    <nav aria-label="Admin pages" className="-mt-2 border-border border-b">
      <ul className="-mx-3 flex flex-wrap gap-x-1 max-sm:-mx-1.5 max-sm:gap-x-0">
        <li>
          <Link to="/admin/users" search={{}} className="page-link max-sm:px-1.5!">
            Users
          </Link>
        </li>
        <li>
          <Link to="/admin/courses" className="page-link max-sm:px-1.5!">
            Course progress
          </Link>
        </li>
        <li>
          <Link to="/admin/invites" className="page-link max-sm:px-1.5!">
            Invites
          </Link>
        </li>
        <li>
          <Link to="/admin/audit" search={{}} className="page-link max-sm:px-1.5!">
            Audit log
          </Link>
        </li>
      </ul>
    </nav>
    <h1 className="mt-7 wrap-anywhere">{title}</h1>
    {about !== undefined && <div className="mt-2 max-w-3xl text-muted-foreground">{about}</div>}
    {outcome !== null && (
      // In view wherever in a long list the button was, and over the page, so that the button stays where it is.
      <div className="settle fixed inset-x-4 bottom-4 z-20 mx-auto max-w-4xl rounded-lg shadow-lg">
        <Notice tone={outcome._tag === "Problem" ? "problem" : "plain"}>
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              {outcome._tag === "Link" ? (
                <OneTimeLink key={Redacted.value(outcome.url)} {...outcome} />
              ) : (
                <p>{outcome.words}</p>
              )}
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="-my-2 -mr-2.5 grid size-11 shrink-0 place-items-center rounded-md -outline-offset-3 hover:bg-foreground/10 active:bg-foreground/20"
            >
              <X aria-hidden="true" className="size-4.5" />
            </button>
          </div>
        </Notice>
      </div>
    )}
    {children}
  </FullPage>
)

const OneTimeLink = ({ what, url }: FreshLink) => {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no")
  const copy = () =>
    navigator.clipboard.writeText(Redacted.value(url)).then(
      () => setCopied("yes"),
      () => setCopied("failed"),
    )
  return (
    <>
      <p>{what} It is not shown again, so send it over a channel you trust.</p>
      <p className="mt-2 break-all font-mono text-mono">{Redacted.value(url)}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button size="small" onClick={() => void copy()}>
          Copy
        </Button>
        {copied !== "no" && (
          <State is={copied === "yes" ? "done" : "failed"}>
            {copied === "yes" ? "Copied." : "It could not be copied. Select it instead."}
          </State>
        )}
      </div>
    </>
  )
}
