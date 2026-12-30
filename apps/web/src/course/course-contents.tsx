/** Every module and lesson of a course. From 1280 px the list of modules stays in view beside them. */
import { useLocation } from "@tanstack/react-router"
import type { ModuleOverview, Resume } from "@workspace/app"
import type { CourseId } from "@workspace/domain"
import { useEffect, useState } from "react"
import { Button } from "../components/ui/button.tsx"
import { useSectionInView } from "../lib/use-section-in-view.ts"
import { ModuleSection } from "./lesson-table.tsx"
import { isShort, moduleAnchor } from "./words.ts"

/** A short course is open. Of a long one, the module to go on with is. */
const openAtFirst = (modules: ReadonlyArray<ModuleOverview>, resume: Resume | null): ReadonlySet<string> => {
  if (isShort(modules)) return new Set(modules.map(({ id }) => id))
  const current = modules.find(({ lessons }) => lessons.some(({ id }) => id === resume?.lessonId)) ?? modules[0]
  return new Set(current === undefined ? [] : [current.id])
}

export const CourseContents = ({
  courseId,
  modules,
  resume,
}: {
  readonly courseId: CourseId
  readonly modules: ReadonlyArray<ModuleOverview>
  readonly resume: Resume | null
}) => {
  const [open, setOpen] = useState(() => openAtFirst(modules, resume))
  const { inView, choose } = useSectionInView(modules.map(({ id }) => moduleAnchor(id)))
  const toggle = (id: string, isOpen: boolean) =>
    setOpen((before) => {
      if (before.has(id) === isOpen) return before
      const after = new Set(before)
      if (isOpen) after.add(id)
      else after.delete(id)
      return after
    })
  // A link to a module, from Home or from anywhere, shows what is in it.
  const linked = useLocation({ select: ({ hash }) => modules.find(({ id }) => moduleAnchor(id) === hash)?.id })
  useEffect(() => {
    if (linked !== undefined) setOpen((before) => new Set([...before, linked]))
  }, [linked])
  // Before the page is live the browser folds and opens alone, unheard. What differs from the server's page is
  // taken over once, after the link above, so that a module folded by then stays folded.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when React takes the folds over
  useEffect(() => {
    for (const { id } of modules) {
      const shown = document.getElementById(moduleAnchor(id))?.querySelector("details")?.open
      if (shown !== undefined && shown !== open.has(id)) toggle(id, shown)
    }
  }, [])
  const areAllOpen = modules.every(({ id }) => open.has(id))
  let lessonsBefore = 0
  return (
    <div className="mt-11 grid gap-x-14 xl:grid-cols-[15rem_minmax(0,1fr)] 2xl:grid-cols-[17rem_minmax(0,1fr)]">
      <nav
        aria-labelledby="modules"
        // No Tab stop of its own when it scrolls, which Firefox would give it: its links are the stops.
        tabIndex={-1}
        className="sticky top-6 max-h-[calc(100dvh-3rem)] -ml-3 self-start overflow-y-auto outline-none max-xl:hidden"
      >
        <h2 id="modules" className="mb-2 flex min-h-9 items-center pl-3">
          Modules
        </h2>
        <ul>
          {modules.map(({ id, title }) => (
            <li key={id}>
              <a
                href={`#${moduleAnchor(id)}`}
                aria-current={moduleAnchor(id) === inView ? "true" : undefined}
                onClick={() => {
                  toggle(id, true)
                  choose(moduleAnchor(id))
                }}
                className="module-link"
              >
                {title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <section aria-labelledby="lessons" className="min-w-0">
        <div className="mb-2 flex min-h-9 items-center justify-between gap-4">
          <h2 id="lessons">Lessons</h2>
          {!isShort(modules) && (
            <Button
              variant="quiet"
              size="inline"
              onClick={() => setOpen(new Set(areAllOpen ? [] : modules.map(({ id }) => id)))}
            >
              {areAllOpen ? "Close all modules" : "Open all modules"}
            </Button>
          )}
        </div>
        <div className="border-input border-b">
          {modules.map((module) => {
            const firstNumber = lessonsBefore + 1
            lessonsBefore += module.lessons.length
            return (
              <ModuleSection
                key={module.id}
                courseId={courseId}
                module={module}
                firstNumber={firstNumber}
                nextLesson={resume?.lessonId ?? null}
                open={open.has(module.id)}
                onToggle={(isOpen) => toggle(module.id, isOpen)}
                withObjectives={isShort(modules)}
              />
            )
          })}
        </div>
      </section>
    </div>
  )
}
