/** Browser storage that may be full, blocked or absent. Then nothing is kept, and nothing breaks. */
import type { BufferStore } from "./workspace.ts"

const attempt = <A>(run: () => A, fallback: A): A => {
  try {
    return run()
  } catch {
    return fallback
  }
}

export const readLocal = (key: string): string | null => attempt(() => localStorage.getItem(key), null)
export const writeLocal = (key: string, value: string | null): void =>
  attempt(() => (value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value)), undefined)

/** Per learner, because several can use one browser. */
export const crashBuffer = (username: string, courseId: string, stepId: string): BufferStore => {
  const key = `draft:${username}:${courseId}:${stepId}`
  return { read: () => readLocal(key), write: (text) => writeLocal(key, text) }
}
