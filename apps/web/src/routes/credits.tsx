/**
 * Credits and licences: public, no sign-in. Lists
 *   - Comprehensive Rust: creator, source link at the pinned commit, licences, the
 *     no-endorsement statement, and what this course changed (from the course attribution);
 *   - the full texts of Apache-2.0 and CC-BY-4.0 (/licenses/<name>.txt);
 *   - the open-source software we distribute: npm packages in the browser bundle (generated
 *     from the build's license file), fonts and icons, the Rust standard library compiled into
 *     every program learners download, and the contents of the published images (Node,
 *     rustc, LLVM, nsjail), from the image build's notices file.
 */
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/credits")({
  component: Credits,
})

function Credits(): never {
  throw new Error("not implemented")
}
