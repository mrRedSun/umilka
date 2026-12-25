import type { ReactNode } from "react"

/** Words that change in place. They always have the room of `widest`, so what is beside them stays. */
export const SameRoom = ({ widest, children }: { readonly widest: ReactNode; readonly children: ReactNode }) => (
  <span className="grid justify-items-center *:[grid-area:1/1]">
    <span>{children}</span>
    <span aria-hidden="true" className="invisible">
      {widest}
    </span>
  </span>
)
