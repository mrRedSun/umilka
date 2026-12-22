/** Credits for adapted material, as pages show them. What a licence asks for is decided here, once. */
import type { Attribution, Course, Lesson } from "@workspace/domain"
import type { LessonAttribution, SourceCredit } from "./services.ts"

/** The licence texts in LICENSES/ are named after the licence. */
const licence = (name: string) => ({ name, url: `/licenses/${name}.txt` })

export const sourceCredit = ({ source, creator, prose, code, changes }: Attribution): SourceCredit => ({
  title: source.title,
  url: source.url,
  commit: source.commit,
  creator,
  prose: licence(prose),
  code: licence(code),
  changes,
})

/** Null for an original lesson: nothing original is ever credited to anyone else. */
export const lessonAttribution = (course: Course, lesson: Lesson): LessonAttribution | null => {
  const { attribution } = course
  if (attribution === null || lesson.adaptedFrom.length === 0) return null
  const adapted = new Set(lesson.adaptedFrom.flatMap(({ steps }) => steps))
  const titles = new Map(lesson.steps.map(({ id, title }) => [id, title]))
  return {
    source: sourceCredit(attribution),
    pages: lesson.adaptedFrom.map(({ path, copyright, license, steps, changes }) => ({
      path,
      url: `${attribution.source.url}/blob/${attribution.source.commit}/${path}`,
      copyright,
      licence: licence(license),
      steps: steps.map((id) => titles.get(id) ?? id),
      changes,
    })),
    originalSteps: lesson.steps.filter(({ id }) => !adapted.has(id)).map(({ title }) => title),
  }
}
