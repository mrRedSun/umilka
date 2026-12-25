/** Finds and lists. Loaded when the palette opens, so that no page pays for it before. */
import { Autocomplete } from "@base-ui/react/autocomplete"
import { useNavigate, useParams } from "@tanstack/react-router"
import { Fragment, useMemo, useState } from "react"
import { signOutHere } from "../account/sign-out.ts"
import { Keys } from "../components/keys.tsx"
import { Button } from "../components/ui/button.tsx"
import { toast } from "../components/ui/toast.tsx"
import { startCourse } from "../course/start-course.ts"
import { plural } from "../lib/plural.ts"
import { chooseTheme } from "../lib/theme.ts"
import { useVisitor } from "../lib/visitor.ts"
import { useContents } from "./contents.ts"
import { type Entry, groupsOf } from "./entries.ts"
import { Field, fieldClass, Row } from "./field.tsx"
import { pageActions } from "./page-actions.ts"
import { type Found, type FoundGroup, type Mark, search } from "./search.ts"

export interface FinderProps {
  readonly query: string
  readonly setQuery: (query: string) => void
  readonly choose: (entry: Entry) => void
  readonly close: () => void
}

const none: ReadonlyArray<FoundGroup<Entry>> = []

export const Finder = ({ query, setQuery, choose, close }: FinderProps) => {
  const visitor = useVisitor()
  const navigate = useNavigate()
  const { courseId, lessonId } = useParams({ strict: false })
  const { contents, load } = useContents(visitor.learner !== null)
  // What the page offered when the palette opened.
  const [actions] = useState(pageActions)

  const courses = contents._tag === "Loaded" ? contents.courses : null
  const groups = useMemo(
    () =>
      groupsOf({
        ...{ visitor, actions, navigate, chooseTheme },
        contents: courses ?? [],
        here: { ...(courseId === undefined ? {} : { courseId }), ...(lessonId === undefined ? {} : { lessonId }) },
        signOut: () => void signOutHere().then(toast),
        startCourse: async (id) => {
          const problem = await startCourse(navigate, id)
          if (problem !== null) toast(problem)
        },
      }),
    [visitor, actions, navigate, courses, courseId, lessonId],
  )
  // Nothing is listed before all of it is there: Enter must not mean something else a moment later.
  const loading = contents._tag === "Loading"
  const found = useMemo(() => search(groups, query), [groups, query])
  const items = loading ? none : found.groups
  const shown = items.reduce((sum, group) => sum + group.items.length, 0)

  return (
    <Autocomplete.Root
      inline
      open
      items={items}
      mode="none"
      autoHighlight="always"
      keepHighlight
      value={query}
      // Choosing an entry closes the palette, and its title is not a query.
      onValueChange={(next, { reason }) => reason !== "item-press" && setQuery(next)}
      itemToStringValue={({ entry }: Found<Entry>) => entry.title}
    >
      <Field close={close}>
        {(ref) => (
          <Autocomplete.Input
            ref={ref}
            aria-label="Lesson, step or action"
            placeholder="Lesson, step or action"
            spellCheck={false}
            className={fieldClass}
          />
        )}
      </Field>
      <Autocomplete.Status className="sr-only">
        {loading
          ? "Loading"
          : shown < found.total
            ? `The first ${shown} of ${found.total} results`
            : plural(shown, "result")}
      </Autocomplete.Status>
      {loading && <Row busy>Loading your lessons</Row>}
      {contents._tag === "Failed" && (
        <Row>
          <p role="alert">Your lessons are not in this list. {contents.words}</p>
          <Button size="small" onClick={() => void load()}>
            Try again
          </Button>
        </Row>
      )}
      <Autocomplete.Empty className="empty:hidden">
        {!loading && (
          <div className="px-5 py-8 sm:px-6">
            <p className="wrap-anywhere font-bold">Nothing has “{query.trim()}” in its name</p>
            <p className="mt-1 text-muted-foreground">Try one word of a lesson or a step, or what you want to do.</p>
          </div>
        )}
      </Autocomplete.Empty>
      <Autocomplete.List className="min-h-0 flex-1 scroll-py-2 overflow-y-auto overscroll-contain px-2 pb-2 outline-none empty:hidden">
        {(group: FoundGroup<Entry>) => (
          <Autocomplete.Group key={group.label} items={group.items}>
            <Autocomplete.GroupLabel className="px-3 pt-4 pb-1.5 font-bold text-muted-foreground sm:px-4">
              {group.label}
            </Autocomplete.GroupLabel>
            <Autocomplete.Collection>
              {(found: Found<Entry>) => <Item key={found.entry.id} found={found} choose={choose} />}
            </Autocomplete.Collection>
          </Autocomplete.Group>
        )}
      </Autocomplete.List>
    </Autocomplete.Root>
  )
}

const Item = ({ found, choose }: { readonly found: Found<Entry>; readonly choose: (entry: Entry) => void }) => {
  const { entry, marks } = found
  const Icon = entry.icon
  return (
    <Autocomplete.Item
      value={found}
      onClick={() => choose(entry)}
      className="flex min-h-11 cursor-pointer select-none items-center gap-3.5 rounded-md px-3 py-2 leading-snug outline-none active:bg-border data-highlighted:bg-muted sm:px-4"
    >
      <Icon aria-hidden="true" className="size-4.5 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-6">
        <span className="wrap-anywhere font-semibold">
          <Marked text={entry.title} marks={marks} />
        </span>
        {entry.place !== null && <span className="wrap-anywhere text-muted-foreground">{entry.place}</span>}
      </span>
      {entry.shortcut !== undefined && (
        <span className="max-sm:hidden">
          <Keys of={entry.shortcut} />
        </span>
      )}
    </Autocomplete.Item>
  )
}

const Marked = ({ text, marks }: { readonly text: string; readonly marks: ReadonlyArray<Mark> }) => (
  <>
    {marks.map(([from, to], index) => (
      <Fragment key={from}>
        {text.slice(marks[index - 1]?.[1] ?? 0, from)}
        <mark className="bg-transparent text-current underline decoration-2 decoration-working-mark underline-offset-4">
          {text.slice(from, to)}
        </mark>
      </Fragment>
    ))}
    {text.slice(marks.at(-1)?.[1] ?? 0)}
  </>
)
