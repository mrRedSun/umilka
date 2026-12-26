/**
 * Learner-facing server functions, one per contract. Each is a top-level createServerFn chain
 * so the Start compiler can split it; the bodies are one service call each.
 */
import { createServerFn } from "@tanstack/react-start"
import { Execution, Learning } from "@workspace/app"
import { Effect } from "effect"
import {
  CompileRun,
  GetContents,
  GetCourse,
  GetCourses,
  GetCredits,
  GetEditorSettings,
  GetHome,
  GetLesson,
  JoinCourse,
  LeaveCourse,
  PrepareCheck,
  RecordEvidence,
  SaveDraft,
  SaveEditorSettings,
} from "./contracts.ts"
import { decodeInput, serve, servePublic } from "./rpc.server.ts"
import { SiteFiles } from "./runtime.ts"

export const getHome = createServerFn({ method: "POST" })
  .validator(decodeInput(GetHome))
  .handler(serve(GetHome, (_input, auth) => Learning.use((l) => l.home(auth))))

export const getContents = createServerFn({ method: "POST" })
  .validator(decodeInput(GetContents))
  .handler(serve(GetContents, (_input, auth) => Learning.use((l) => l.contents(auth))))

export const getCourses = createServerFn({ method: "POST" })
  .validator(decodeInput(GetCourses))
  .handler(servePublic(GetCourses, (_input, auth) => Learning.use((l) => l.courses(auth))))

export const getCourse = createServerFn({ method: "POST" })
  .validator(decodeInput(GetCourse))
  .handler(servePublic(GetCourse, ({ courseId }, auth) => Learning.use((l) => l.course(auth, courseId))))

export const joinCourse = createServerFn({ method: "POST" })
  .validator(decodeInput(JoinCourse))
  .handler(serve(JoinCourse, ({ courseId }, auth) => Learning.use((l) => l.join(auth, courseId))))

export const leaveCourse = createServerFn({ method: "POST" })
  .validator(decodeInput(LeaveCourse))
  .handler(serve(LeaveCourse, ({ courseId }, auth) => Learning.use((l) => Effect.as(l.leave(auth, courseId), null))))

export const getCredits = createServerFn({ method: "POST" })
  .validator(decodeInput(GetCredits))
  .handler(
    servePublic(GetCredits, () =>
      Effect.all({
        sources: Learning.use((l) => l.credits),
        packages: SiteFiles.use(({ packages }) => Effect.succeed(packages)),
        images: SiteFiles.use(({ images }) => Effect.succeed(images)),
      }),
    ),
  )

export const getLesson = createServerFn({ method: "POST" })
  .validator(decodeInput(GetLesson))
  .handler(serve(GetLesson, ({ courseId, lessonId }, auth) => Learning.use((l) => l.lesson(auth, courseId, lessonId))))

export const recordEvidence = createServerFn({ method: "POST" })
  .validator(decodeInput(RecordEvidence))
  .handler(serve(RecordEvidence, (input, auth) => Learning.use((l) => l.record(auth, input))))

export const saveDraft = createServerFn({ method: "POST" })
  .validator(decodeInput(SaveDraft))
  .handler(serve(SaveDraft, (input, auth) => Learning.use((l) => l.saveDraft(auth, input))))

export const compileRun = createServerFn({ method: "POST" })
  .validator(decodeInput(CompileRun))
  .handler(serve(CompileRun, (input, auth) => Execution.use((x) => x.compileRun(auth, input))))

export const prepareCheck = createServerFn({ method: "POST" })
  .validator(decodeInput(PrepareCheck))
  .handler(serve(PrepareCheck, (input, auth) => Execution.use((x) => x.prepareCheck(auth, input))))

export const getEditorSettings = createServerFn({ method: "POST" })
  .validator(decodeInput(GetEditorSettings))
  .handler(serve(GetEditorSettings, (_input, auth) => Learning.use((l) => l.editorSettings(auth))))

export const saveEditorSettings = createServerFn({ method: "POST" })
  .validator(decodeInput(SaveEditorSettings))
  .handler(
    serve(SaveEditorSettings, (settings, auth) =>
      Learning.use((l) => Effect.as(l.saveEditorSettings(auth, settings), null)),
    ),
  )
