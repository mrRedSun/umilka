/**
 * The two places the logo shows: the header and the browser tab. Drawn in the page's own colours,
 * so it follows the theme switch. Only the tab's icon follows the system, because it sits on the
 * browser's own ground.
 */
import { brand } from "@workspace/brand"
import { cn } from "../lib/cn.ts"
import icon from "./favicon.svg?url"

/** A "u" whose right side is a run button, on its grid of 18 units. */
const Mark = () => (
  <>
    <path d="M2 2h3.8v7.5a3 3 0 0 0 4.67 2.49L14.98 8.96A6.5 6.5 0 1 1 2 9.5z" />
    <path className="fill-(--logo-run)" d="M11 2l6.4 4.3-6.4 4.3z" />
  </>
)

/**
 * Mark and name. `compact` leaves the mark alone on a phone, for a header that also has to say
 * where the learner is.
 */
export const Logo = ({ compact = false }: { readonly compact?: boolean }) => (
  <>
    {/* Six units to the pixel: the name's flat edges fall on whole pixels. */}
    <svg
      role="img"
      aria-label={brand.title}
      viewBox="0 0 832 156"
      className={cn("h-[26px] w-auto fill-foreground", compact && "max-sm:hidden")}
    >
      <g transform="scale(11.15) translate(-2 -2)">
        <Mark />
      </g>
      <path
        transform="translate(228)"
        d="M0 44h25v68a20 20 0 0 0 40 0V44h25v110H45a45 45 0 0 1-45-45zM114 44h106a39 39 0 0 1 39 39v71h-25V83.5a17.5 17.5 0 0 0-35 0V154h-25V83.5a17.5 17.5 0 0 0-35 0V154h-25zM283 44h25v110h-25zM283 0h25v25h-25zM332 0h25v112a20 20 0 0 0 20 20h9v22h-9a45 45 0 0 1-45-45zM403 0h25v86l35-42h31l-37 46 42 64h-30l-29-44-12 14v30h-25zM604 44v110h-47a45 45 0 0 1-45-45V89a45 45 0 0 1 45-45zM558 66a21 21 0 0 0-21 21v24a21 21 0 0 0 42 0V87a21 21 0 0 0-21-21z"
      />
    </svg>
    {compact && (
      // The drawing has a margin of its own; without it the stem lines up with the text below.
      <svg
        role="img"
        aria-label={brand.title}
        viewBox="0 0 18 18"
        className="-ml-[3.5px] size-8 fill-foreground sm:hidden"
      >
        <Mark />
      </svg>
    )}
  </>
)

export const favicon = { rel: "icon", type: "image/svg+xml", href: icon } as const
