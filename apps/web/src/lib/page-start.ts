/** Where the keyboard and a screen reader begin on a page the learner has just gone to: at its heading. */
import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"

/** Whether a dialog is open that keeps the page behind it. A toast is a dialog too, but does not. */
export const isBehindDialog = (): boolean =>
  document.querySelector(
    'dialog[open], :is([role="dialog"], [role="alertdialog"]):not([aria-modal="false"], [inert])',
  ) !== null

/** Unless something in the page has the focus already, such as a field that takes it by itself. */
export const startOfPage = (): void => {
  const main = document.getElementById("main")
  if (main === null || main.contains(document.activeElement) || isBehindDialog()) return
  const start = main.querySelector<HTMLElement>("h1") ?? main
  start.tabIndex = -1
  start.focus({ preventScroll: true })
}

export const usePageStart = (): void => {
  const router = useRouter()
  useEffect(
    () =>
      router.subscribe("onRendered", ({ fromLocation, pathChanged }) => {
        if (fromLocation !== undefined && pathChanged) startOfPage()
      }),
    [router],
  )
}
