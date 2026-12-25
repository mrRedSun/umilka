/** What umilka is, in three short facts: for a visitor, and for a learner who begins. */
import { BookOpen, Cpu, UserRound } from "lucide-react"

const facts = [
  [BookOpen, "Read a little, then do it", "Short explanations, with exercises and questions between them."],
  [Cpu, "Real programs", "A real compiler builds your code, and it runs in your browser."],
  [UserRound, "Nothing is lost", "Your code and your progress are kept in your account."],
] as const

export const Facts = () => (
  <ul className="grid gap-x-8 gap-y-5 sm:grid-cols-3">
    {facts.map(([Icon, title, words]) => (
      <li key={title}>
        <Icon aria-hidden="true" className="size-5" />
        <h3 className="mt-2 leading-snug">{title}</h3>
        <p className="mt-1 text-muted-foreground leading-snug">{words}</p>
      </li>
    ))}
  </ul>
)
