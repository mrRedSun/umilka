/** In the place of a list without entries. */
import type { ReactNode } from "react"

export const Nothing = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <div className="linen mt-6 grid min-h-[42dvh] content-center justify-items-start rounded-xl bg-muted p-4 sm:p-10">
    <div className="rounded-lg bg-background px-6 py-5">
      <p className="font-bold">{title}</p>
      <div className="mt-3">{children}</div>
    </div>
  </div>
)
