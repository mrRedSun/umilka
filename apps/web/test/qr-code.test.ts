import { createHash } from "node:crypto"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"
import { QrCode } from "../src/components/qr-code.tsx"

const text = "otpauth://totp/umilka:ada?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=umilka"

it("draws the code that a decoder from another author has read", () => {
  const svg = renderToStaticMarkup(createElement(QrCode, { text, label: "QR code" }))
  // jsQR 1.4.0 read `text` from this picture. Another hash has to be read by a decoder again.
  expect(createHash("sha256").update(svg).digest("hex")).toBe(
    "e83877edae4e599426a552cfa6ba3bc9465e80f20721d006d2914f8a8d603763",
  )
  // Nothing in it that the content security policy would block.
  expect(svg).not.toMatch(/style=|href=|<script|<image/)
})
