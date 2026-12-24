/** What the admin pages share. Plain on purpose: data and actions are in load.ts and use-actions.ts. */
import { Link } from "@tanstack/react-router"
import { Redacted } from "effect"
import { type ReactNode, useState } from "react"
import { Notice } from "../components/notice.tsx"
import type { Said } from "../components/section.tsx"
import { Page } from "../components/shell.tsx"
import { State } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import type { FreshLink } from "./use-actions.ts"

export const AdminPage = ({
  title,
  said = null,
  link = null,
  children,
}: {
  readonly title: string
  readonly said?: Said
  readonly link?: FreshLink | null
  readonly children: ReactNode
}) => (
  <Page wide>
    <nav aria-label="Admin pages" className="flex flex-wrap gap-x-6 gap-y-2">
      <Link
        to="/admin/users"
        search={{}}
        className="link"
        activeProps={{ className: "font-bold decoration-[3px] decoration-current" }}
      >
        Users
      </Link>
      <Link
        to="/admin/invites"
        className="link"
        activeProps={{ className: "font-bold decoration-[3px] decoration-current" }}
      >
        Invites
      </Link>
      <Link
        to="/admin/audit"
        search={{}}
        className="link"
        activeProps={{ className: "font-bold decoration-[3px] decoration-current" }}
      >
        Audit log
      </Link>
    </nav>
    <h1 className="mt-6">{title}</h1>
    {said !== null && (
      <Notice tone={said.tone} className="mt-4">
        {said.words}
      </Notice>
    )}
    {link !== null && <OneTimeLink key={Redacted.value(link.url)} {...link} />}
    {children}
  </Page>
)

const OneTimeLink = ({ what, url }: FreshLink) => {
  const [copied, setCopied] = useState<"no" | "yes" | "failed">("no")
  const copy = () =>
    navigator.clipboard.writeText(Redacted.value(url)).then(
      () => setCopied("yes"),
      () => setCopied("failed"),
    )
  return (
    <Notice className="mt-4">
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
    </Notice>
  )
}

/**
 * As wide as the window. Where that is too narrow the table scrolls, and the page does not: `relative`
 * keeps the words for screen readers, which are positioned, inside what scrolls.
 */
export const Table = ({
  label,
  columns,
  children,
}: {
  readonly label: string
  readonly columns: ReadonlyArray<string>
  readonly children: ReactNode
}) => (
  // biome-ignore lint/a11y/noNoninteractiveTabindex: what scrolls has to be reachable by keyboard
  <section aria-label={label} tabIndex={0} className="relative -mx-3 mt-6 overflow-x-auto">
    <table className="w-full text-left">
      <thead>
        <tr className="border-input border-b">
          {columns.map((name) => (
            <th key={name} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </section>
)

export const Row = ({ children }: { readonly children: ReactNode }) => (
  <tr className="border-border border-b align-baseline transition-colors hover:bg-muted">{children}</tr>
)
export const Cell = ({ children }: { readonly children: ReactNode }) => (
  <td className="whitespace-nowrap px-3 py-2.5">{children}</td>
)
