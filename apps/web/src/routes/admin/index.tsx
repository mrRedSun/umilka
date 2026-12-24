/** /admin: on to the users, or first through single sign-on for an admin who came in with a password. */
import { createFileRoute } from "@tanstack/react-router"
import { SignOn } from "../../account/sign-on.tsx"
import { adminDoor } from "../../admin/access.ts"
import { Message } from "../../components/shell.tsx"
import { pageTitle } from "../../lib/page-title.ts"

export const Route = createFileRoute("/admin/")({
  loader: adminDoor,
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: pageTitle("Admin") }] }),
  component: AdminDoor,
})

function AdminDoor() {
  const { signOn } = Route.useLoaderData()
  return (
    <Message
      title="Sign in once more"
      action={signOn === null ? undefined : <SignOn label={signOn} to="/admin/users" />}
    >
      <p>You are signed in with a password. Admin work on this site needs single sign-on.</p>
    </Message>
  )
}
