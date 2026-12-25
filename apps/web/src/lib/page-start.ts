/**
 * Where the keyboard and a screen reader begin on a page the learner has just gone to: at its heading, or in
 * the code of an exercise. The code often arrives later than the page, so the page begins at its heading and
 * the editor takes over from there (`startInCode`), never the other way round.
 */
import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { areBeside } from "./beside.ts"
import { giveFocus } from "./keep-focus.ts"

/** Whether a dialog is open that keeps the page behind it. A toast is a dialog too, but does not. */
export const isBehindDialog = (): boolean =>
  document.querySelector(
    'dialog[open], :is([role="dialog"], [role="alertdialog"]):not([aria-modal="false"], [inert])',
  ) !== null

/** Beside the instructions. A finger would bring up a keyboard over them. */
const codeIsInView = () => areBeside() && window.matchMedia("(pointer: fine)").matches

/** The code of an exercise, where it is in view and can be changed. */
const codeIn = (main: HTMLElement): HTMLElement | null =>
  codeIsInView() ? main.querySelector<HTMLElement>("[data-start] .cm-content[contenteditable=true]") : null

/** Unless something in the page has the focus already, such as a field that takes it by itself. */
export const startOfPage = (): void => {
  const main = document.getElementById("main")
  if (main === null || main.contains(document.activeElement) || isBehindDialog()) return
  const heading = main.querySelector<HTMLElement>("h1") ?? main
  heading.tabIndex = -1
  const start = codeIn(main) ?? heading
  giveFocus(start)
}

/** The editor has arrived. It takes the focus only from where the page put it: nowhere, or on the heading. */
export const startInCode = (): void => {
  const main = document.getElementById("main")
  const { activeElement } = document
  const isAtStart = activeElement === document.body || activeElement === main?.querySelector("h1")
  const code = main !== null && isAtStart && !isBehindDialog() ? codeIn(main) : null
  if (code !== null) giveFocus(code)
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
