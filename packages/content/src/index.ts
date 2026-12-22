/**
 * Content-as-code compiler and the content CLI. Build time only: the web server never parses
 * YAML or Markdown; it decodes the bundles this package writes (CourseBundle).
 *
 * Pipeline per course (docs/COURSE-FORMAT.md):
 *   load.ts       course.yaml, modules, lessons and steps as they are on disk
 *   normalize.ts  each step, kind-agnostic, into the object its kind's schema decodes
 *   step.ts       Schema decoding with MarkdownCompiler (markdown.ts) and CourseTechnology
 *   compile.ts    ids, links, practice and licence rules, the Course and its index
 *   cli.ts        the commands: lock rules, NOTICE, upstream, bundles, scaffolding
 *
 * The composition root that passes the technology registry is apps/web/scripts/content.ts.
 * verify.ts compiles and runs author code against the compile sandbox (compile-client.ts).
 */

export { type CliOptions, runCli } from "./cli.ts"
export { type Compilation, type CompiledCourse, type CompileOptions, compileCourses } from "./compile.ts"
export { checkLock, type LockProblem, nextLock } from "./rules/lock.ts"
export { UpstreamFetch, UpstreamFetchLive, UpstreamUnreachable } from "./upstream.ts"
