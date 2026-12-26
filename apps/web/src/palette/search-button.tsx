import { Search } from "lucide-react"
import { Keys } from "../components/keys.tsx"
import { Button } from "../components/ui/button.tsx"
import { ariaKeys } from "../lib/keyboard.ts"
import { soon } from "../lib/later.ts"
import { useVisitor } from "../lib/visitor.ts"
import { loadFinder, usePalette } from "./palette.tsx"

export const SearchButton = () => {
  const { show } = usePalette()
  const { keyboard } = useVisitor()
  // It is on its way before the click.
  const prepare = soon(loadFinder)
  return (
    <Button
      variant="ghost"
      size="bar"
      aria-haspopup="dialog"
      aria-keyshortcuts={ariaKeys("palette", keyboard)}
      onClick={show}
      onPointerEnter={prepare}
      onFocus={prepare}
    >
      <Search aria-hidden="true" className="size-4.5" />
      <span className="max-lg:sr-only">Search</span>
      <span aria-hidden="true" className="max-lg:hidden">
        <Keys of="palette" />
      </span>
    </Button>
  )
}
