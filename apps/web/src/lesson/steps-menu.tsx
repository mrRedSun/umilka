/** The name of the lesson in the header, and under it all its steps with their states. */
import { Link } from "@tanstack/react-router"
import { ChevronDown, List } from "lucide-react"
import { State } from "../components/state.tsx"
import { Button } from "../components/ui/button.tsx"
import { Menu, MenuLink, MenuSeparator } from "../components/ui/menu.tsx"
import { kindWords } from "../steps/types.ts"
import type { OpenLesson } from "./open-lesson.tsx"
import { progressOf, statusWords } from "./status.tsx"

export const StepsMenu = ({ lesson, current }: OpenLesson) => {
  const { page, statusOf } = lesson
  const { courseId, lessonId } = { courseId: page.course.id, lessonId: page.lesson.id }
  return (
    <Menu
      align="start"
      trigger={
        <Button variant="ghost" size="bar" className="-mx-3 shrink py-1.5 text-left leading-snug">
          <span className="wrap-anywhere min-w-0 font-bold">
            <span className="sr-only">Steps in </span>
            {page.lesson.title}
          </span>
          <ChevronDown aria-hidden="true" className="size-4.5 shrink-0" />
        </Button>
      }
    >
      {page.steps.map((slot, index) => {
        const status = statusOf(slot)
        const here = slot === current
        return (
          <MenuLink
            key={slot.view.id}
            label={slot.view.title}
            {...(here ? { "aria-current": "page" as const } : {})}
            className="py-2 leading-snug aria-[current]:bg-muted aria-[current]:font-bold sm:gap-4"
            render={
              <Link to="/learn/$courseId/$lessonId" params={{ courseId, lessonId }} search={{ step: slot.view.id }} />
            }
          >
            <span className="w-5 shrink-0 text-right font-normal text-muted-foreground">{index + 1}</span>
            <span className="min-w-0 flex-1 sm:pr-6">{slot.view.title}</span>
            <span className="w-20 font-normal text-muted-foreground max-sm:hidden">{kindWords[slot.view._tag]}</span>
            <State is={progressOf(status)} className="shrink-0 font-normal max-sm:max-w-32 sm:w-48">
              {statusWords(status) ?? "Not started"}
            </State>
          </MenuLink>
        )
      })}
      <MenuSeparator />
      <MenuLink render={<Link to="/courses/$courseId" params={{ courseId }} />}>
        <List aria-hidden="true" className="size-4.5" />
        All lessons
      </MenuLink>
    </Menu>
  )
}
