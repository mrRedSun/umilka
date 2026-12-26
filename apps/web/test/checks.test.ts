import { expect, it } from "vitest"
import { seamsApart } from "../src/lesson/checks.tsx"

/** How long one seam takes to close (lesson.css). */
const seam = 170

it("the seams of the checks close one after another, and the last one within half a second", () => {
  expect(seamsApart(2)).toBeGreaterThan(seam)
  for (let seams = 1; seams <= 12; seams++) {
    expect(seamsApart(seams)).toBeGreaterThan(20)
    expect((seams - 1) * seamsApart(seams) + seam).toBeLessThanOrEqual(500)
  }
})
