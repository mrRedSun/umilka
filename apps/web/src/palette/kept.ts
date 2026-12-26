/** The names of the lessons and steps, once they have been loaded, for the life of the page. */
import type { CourseContents } from "@workspace/app"

type Contents = ReadonlyArray<CourseContents>

let contents: Contents | null = null

export const keptContents = (): Contents | null => contents
export const keepContents = (loaded: Contents): void => {
  contents = loaded
}
/** They also say which courses are joined. After a change to that they are asked for again. */
export const forgetContents = (): void => {
  contents = null
}
/** Work in a lesson joins its course, and nobody tells the page. */
export const forgetUnlessJoined = (courseId: string): void => {
  if (contents?.some(({ id, joined }) => id === courseId && !joined)) forgetContents()
}
