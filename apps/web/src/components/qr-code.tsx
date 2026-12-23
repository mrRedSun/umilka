/** A QR code drawn here, as one path of an SVG. Always dark on white, because that is what cameras read. */
import { generate } from "lean-qr"

/** The empty margin the standard asks for. */
const quiet = 4

export const QrCode = ({ text, label }: { readonly text: string; readonly label: string }) => {
  const code = generate(text)
  const dots: Array<string> = []
  for (let y = 0; y < code.size; y++) {
    for (let x = 0; x < code.size; x++) if (code.get(x, y)) dots.push(`M${x + quiet} ${y + quiet}h1v1h-1z`)
  }
  const size = code.size + 2 * quiet
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="size-56">
      <rect width={size} height={size} fill="#fff" />
      <path d={dots.join("")} fill="#000" />
    </svg>
  )
}
