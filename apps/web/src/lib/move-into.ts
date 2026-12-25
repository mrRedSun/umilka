/** What a browser without `moveBefore` loses when it takes a part out of the page and puts it in again. */
const moveByHand = (home: Element, part: Element): void => {
  const scrolled = [...part.querySelectorAll("*")]
    .map((element) => ({ element, left: element.scrollLeft, top: element.scrollTop }))
    .filter(({ left, top }) => left !== 0 || top !== 0)
  const { activeElement } = document
  home.append(part)
  for (const { element, left, top } of scrolled) element.scrollTo({ left, top, behavior: "instant" })
  if (activeElement instanceof HTMLElement && part.contains(activeElement)) activeElement.focus({ preventScroll: true })
}

/** Makes a part of the page the last thing in another. One sees nothing of it, and what has the focus keeps it. */
export const moveInto = (home: Element, part: Element): void => {
  if (part.parentElement === home) return
  // The types say that every browser has it. WebKit 27.2 does not.
  if ("moveBefore" in Element.prototype) home.moveBefore(part, null)
  else moveByHand(home, part)
}
