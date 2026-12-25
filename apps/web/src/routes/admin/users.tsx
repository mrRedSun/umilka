/** /admin/users?q=<part of a name>&after=<username>: everybody who has an account, and what can be done about it. */
import { createFileRoute, Link } from "@tanstack/react-router"
import type { UserSummary } from "@workspace/app"
import type { ReactNode } from "react"
import { needAdmin } from "../../admin/access.ts"
import { Disabled } from "../../admin/disabled.tsx"
import { Filters, TextFilter } from "../../admin/filters.tsx"
import { AdminPage } from "../../admin/layout.tsx"
import { loadUsers, type UsersSearch } from "../../admin/load.ts"
import { Nothing } from "../../admin/nothing.tsx"
import { toDisable, toMakeAdmin, toMakeLearner, toTurnOffCodes } from "../../admin/questions.ts"
import { filterIn, foundWords } from "../../admin/search.ts"
import { type Column, Pager, Table } from "../../admin/table.tsx"
import { useUserActions } from "../../admin/use-actions.ts"
import { useQuestion } from "../../components/question.tsx"
import { ActionButton } from "../../components/ui/action-button.tsx"
import { Button, buttonVariants } from "../../components/ui/button.tsx"
import { useFocusHome } from "../../components/ui/focus.ts"
import { pageTitle } from "../../lib/page-title.ts"
import { utcDay } from "../../lib/time.ts"
import { useVisitor } from "../../lib/visitor.ts"

export const Route = createFileRoute("/admin/users")({
  validateSearch: ({ q, after }: Record<string, unknown>): UsersSearch => ({ q: filterIn(q), after: filterIn(after) }),
  beforeLoad: needAdmin,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, abortController }) => loadUsers(deps, { abortController }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Users") }] }),
  component: Users,
})

/** Where the column is narrow, it breaks between the two numbers and nowhere else. */
const CoursesWords = ({ joined, finished }: UserSummary["courses"]) =>
  joined === 0 ? (
    "None joined"
  ) : (
    <>
      <span className="whitespace-nowrap">{joined} joined,</span>{" "}
      <span className="whitespace-nowrap">{finished} finished</span>
    </>
  )

const signsInWith = ({ password, totp, linked }: UserSummary, passwords: boolean): string => {
  const ways = [
    ...(password && passwords ? [totp ? "password and code" : "password"] : []),
    ...(linked ? ["single sign-on"] : []),
  ]
  return ways.length === 0 ? "nothing" : ways.join(", ")
}

function Users() {
  const { items, total, next } = Route.useLoaderData()
  const { q, after } = Route.useSearch()
  const navigate = Route.useNavigate()
  const { learner, passwords } = useVisitor()
  const actions = useUserActions()
  const { ask, dialog } = useQuestion()
  const isMe = ({ username }: UserSummary) => username === learner?.username
  const columns: ReadonlyArray<Column<UserSummary>> = [
    {
      name: "Username",
      as: "title",
      long: true,
      show: ({ username }) => (
        <Link to="/admin/audit" search={{ user: username }} preload={false} className="link">
          <span className="sr-only">What happened to </span>
          {username}
        </Link>
      ),
    },
    { name: "Name", long: true, show: (user) => `${user.displayName}${isMe(user) ? " (you)" : ""}` },
    { name: "Role", show: ({ role }) => (role === "admin" ? "Admin" : "Learner") },
    { name: "Signs in with", long: true, show: (user) => signsInWith(user, passwords) },
    {
      name: "Courses",
      long: true,
      show: ({ id, username, courses }) => (
        <Link to="/admin/users/$userId" params={{ userId: id }} className="link">
          <span className="sr-only">Courses of {username}: </span>
          <CoursesWords {...courses} />
        </Link>
      ),
    },
    { name: "Since", show: ({ createdAt }) => utcDay(createdAt) },
    { name: "State", show: ({ disabled }) => (disabled ? <Disabled /> : "Active") },
    {
      name: "Actions",
      as: "actions",
      show: (user) => <Actions user={user} isMe={isMe(user)} passwords={passwords} actions={actions} ask={ask} />,
    },
  ]
  return (
    <AdminPage title="Users" outcome={actions.outcome} onClose={actions.close}>
      <Filters
        label="Find users"
        values={{ q: q ?? "" }}
        found={foundWords(total, "user", "users", [q])}
        apply={(value) => void navigate({ search: { q: filterIn(value("q")) }, replace: true, resetScroll: false })}
      >
        <TextFilter name="q" label="Part of a username or name" />
      </Filters>
      {items.length > 0 ? (
        <Table label="Users" columns={columns} items={items} keyOf={({ id }) => id} />
      ) : (
        <Nothing title="Nobody here has that name">
          <Link to="/admin/users" search={{}} className={buttonVariants()}>
            Show all users
          </Link>
        </Nothing>
      )}
      <Pager>
        {after !== undefined && (
          <Link to="/admin/users" search={{ q }} className={buttonVariants()}>
            First page
          </Link>
        )}
        {next !== null && (
          <Link to="/admin/users" search={{ q, after: next }} className={buttonVariants()}>
            Next page
          </Link>
        )}
      </Pager>
      {dialog}
    </AdminPage>
  )
}

const Actions = ({
  user,
  isMe,
  passwords,
  actions: { busy, resetLink, turnOffTotp, disable, enable, giveRole },
  ask,
}: {
  readonly user: UserSummary
  /** Nobody disables themselves or changes their own role. */
  readonly isMe: boolean
  readonly passwords: boolean
  readonly actions: ReturnType<typeof useUserActions>
  readonly ask: ReturnType<typeof useQuestion>["ask"]
}) => {
  const { username, role, disabled, totp } = user
  return (
    <div {...useFocusHome()} className="flex flex-wrap gap-2 rounded-md min-[100rem]:min-w-[33.5rem]">
      {passwords && !disabled && (
        <ActionButton size="small" inactive={busy} act={() => resetLink(user)}>
          <Named of={`for ${username}`}>Reset link</Named>
        </ActionButton>
      )}
      {!isMe && (
        <Button
          size="small"
          inactive={busy}
          onClick={() =>
            role === "admin"
              ? ask(toMakeLearner(username), () => giveRole(user, "user"))
              : ask(toMakeAdmin(username), () => giveRole(user, "admin"))
          }
        >
          <Named of={`of ${username}`}>{role === "admin" ? "Make a learner" : "Make an admin"}</Named>
        </Button>
      )}
      {totp && (
        <Button
          size="small"
          variant="danger"
          inactive={busy}
          onClick={() => ask(toTurnOffCodes(username), () => turnOffTotp(user))}
        >
          <Named of={`for ${username}`}>Turn off codes</Named>
        </Button>
      )}
      {disabled ? (
        <ActionButton size="small" inactive={busy} act={() => enable(user)}>
          <Named of={username}>Enable</Named>
        </ActionButton>
      ) : (
        !isMe && (
          <Button
            size="small"
            variant="danger"
            inactive={busy}
            onClick={() => ask(toDisable(username), () => disable(user))}
          >
            <Named of={username}>Disable</Named>
          </Button>
        )
      )}
    </div>
  )
}

/** The eye sees the row. A screen reader hears whom it is about. */
const Named = ({ of, children }: { readonly of: string; readonly children: ReactNode }) => (
  <span>
    {children}
    <span className="sr-only"> {of}</span>
  </span>
)
