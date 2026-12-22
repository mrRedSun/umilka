/**
 * Learner-facing server functions, one per contract. Each is a top-level createServerFn chain
 * so the Start compiler can split it; the bodies are one service call each.
 */
import { createServerFn } from "@tanstack/react-start"
import { Execution, Learning } from "@workspace/app"
import { CompileRun, GetLesson, PrepareCheck, RecordEvidence, SaveDraft, SaveEditorSettings } from "./contracts.ts"
import { decodeInput, serve } from "./rpc.server.ts"

export const getLesson = createServerFn({ method: "POST" })
  .validator(decodeInput(GetLesson))
  .handler(
    serve(GetLesson, ({ courseId, lessonId }, { auth }) => Learning.use((l) => l.lesson(auth, courseId, lessonId))),
  )

export const recordEvidence = createServerFn({ method: "POST" })
  .validator(decodeInput(RecordEvidence))
  .handler(serve(RecordEvidence, (input, { auth }) => Learning.use((l) => l.record(auth, input))))

export const saveDraft = createServerFn({ method: "POST" })
  .validator(decodeInput(SaveDraft))
  .handler(serve(SaveDraft, (input, { auth }) => Learning.use((l) => l.saveDraft(auth, input))))

export const compileRun = createServerFn({ method: "POST" })
  .validator(decodeInput(CompileRun))
  .handler(serve(CompileRun, (input, { auth }) => Execution.use((x) => x.compileRun(auth, input))))

export const prepareCheck = createServerFn({ method: "POST" })
  .validator(decodeInput(PrepareCheck))
  .handler(serve(PrepareCheck, (input, { auth }) => Execution.use((x) => x.prepareCheck(auth, input))))

export const saveEditorSettings = createServerFn({ method: "POST" })
  .validator(decodeInput(SaveEditorSettings))
  .handler(serve(SaveEditorSettings, (settings, { auth }) => Learning.use((l) => l.saveEditorSettings(auth, settings))))
