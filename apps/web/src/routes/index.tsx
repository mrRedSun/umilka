/** Home: the signed-in learner's courses with progress and a resume link; sign-in otherwise. */
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/")({
  component: Home,
})

function Home(): never {
  throw new Error("not implemented")
}
