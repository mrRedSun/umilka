/** In every editor's toolbar, and empty unless the learner wants Vim and its code did not load. */
import { useEffect, useId } from "react"
import { Button } from "../components/ui/button.tsx"
import { useVimMode } from "./vim-mode.tsx"

export const VimTrouble = () => {
  const { failed, retry, claimVoice, voice } = useVimMode()
  const id = useId()
  useEffect(() => claimVoice(id), [claimVoice, id])
  if (voice !== id) return null
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 text-sm">
      {/* Always there, or a screen reader would not say what appears in it. */}
      <span role="status" className="text-muted-foreground">
        {failed && "Vim did not load, so these are the standard keys."}
      </span>
      {failed && (
        <Button variant="quiet" size="inline" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  )
}
