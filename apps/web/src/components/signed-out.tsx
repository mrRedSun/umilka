/**
 * Said on top of the page when the session has ended. It takes no focus and moves nothing, because it
 * can come in the middle of a line of code.
 */
import { Link, useLocation } from "@tanstack/react-router"
import { useSignedOut } from "../lib/signed-out.ts"
import { Notice } from "./notice.tsx"

export const SignedOut = () => {
  const signedOut = useSignedOut()
  const { href, pathname } = useLocation()
  if (!signedOut || pathname === "/sign-in") return null
  return (
    <div className="fixed inset-x-0 top-0 z-40 p-2">
      <Notice tone="problem" className="settle mx-auto max-w-2xl">
        You are signed out. Code you wrote is kept in this browser.{" "}
        <Link to="/sign-in" search={{ to: href }} className="link">
          Sign in to go on
        </Link>
      </Notice>
    </div>
  )
}
