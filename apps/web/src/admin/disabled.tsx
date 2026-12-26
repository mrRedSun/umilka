import { Ban } from "lucide-react"

/** An account that cannot sign in: a word and an icon, as for every state. */
export const Disabled = () => (
  <span className="inline-flex items-center gap-2 font-semibold">
    <Ban aria-hidden="true" className="size-4.5" />
    Disabled
  </span>
)
