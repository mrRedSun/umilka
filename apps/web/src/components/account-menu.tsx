/** Who is signed in, and what they do about themselves: settings, theme, the admin pages, signing out. */
import { Link } from "@tanstack/react-router"
import { LogOut, Settings, ShieldCheck, SunMoon, UserRound } from "lucide-react"
import { signOutHere } from "../account/sign-out.ts"
import { useVisitor } from "../lib/visitor.ts"
import { ThemeChoice } from "./theme-choice.tsx"
import { Button } from "./ui/button.tsx"
import { Menu, MenuItem, MenuLink, MenuSeparator } from "./ui/menu.tsx"
import { toast } from "./ui/toast.tsx"

const icon = "size-4.5"

export const AccountMenu = () => {
  const { learner, accounts } = useVisitor()
  if (learner === null) return <ForVisitors accounts={accounts} />
  return (
    <Menu
      trigger={
        <Button variant="ghost" size="bar">
          <UserRound aria-hidden="true" className={icon} />
          <span className="max-sm:sr-only">Account</span>
        </Button>
      }
    >
      {/* The development learner has no name that says anything, and no account to leave. */}
      {accounts && (
        <>
          <p className="wrap-anywhere max-w-72 px-3 py-2 leading-snug">
            <span className="block font-bold">{learner.displayName}</span>
            <span className="text-muted-foreground">{learner.username}</span>
          </p>
          <MenuSeparator />
        </>
      )}
      <MenuLink render={<Link to="/settings" />}>
        <Settings aria-hidden="true" className={icon} />
        Settings
      </MenuLink>
      {learner.admin !== "no" && (
        <MenuLink render={<Link to="/admin" />}>
          <ShieldCheck aria-hidden="true" className={icon} />
          Admin
        </MenuLink>
      )}
      <MenuSeparator />
      <ThemeChoice />
      {accounts && (
        <>
          <MenuSeparator />
          <MenuItem onClick={() => void signOutHere().then(toast)}>
            <LogOut aria-hidden="true" className={icon} />
            Sign out
          </MenuItem>
        </>
      )}
    </Menu>
  )
}

const ForVisitors = ({ accounts }: { readonly accounts: boolean }) => (
  <>
    <Menu
      trigger={
        <Button variant="ghost" size="bar">
          <SunMoon aria-hidden="true" className={icon} />
          <span className="max-sm:sr-only">Theme</span>
        </Button>
      }
    >
      <ThemeChoice />
    </Menu>
    {accounts && (
      <Link to="/sign-in" className="flex min-h-11 items-center rounded-md px-3 font-semibold hover:bg-muted">
        Sign in
      </Link>
    )}
  </>
)
