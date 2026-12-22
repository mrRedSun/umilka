/**
 * `pnpm content <command>`: the composition root of the content CLI. It is the one place that
 * knows both the compiler and the technology registry.
 */
import { runCli, UpstreamFetchLive } from "@workspace/content"
import { Effect } from "effect"
import { technologies } from "../src/technologies.ts"

const noticeFooter = `
Test fixtures
-------------

packages/content/test/fixtures/upstream holds unmodified pages of Comprehensive Rust, recorded
to test \`content upstream\` offline. Its README names their source, commit and licences.

Software
--------

Open-source software distributed with the application (npm packages in the browser bundle, the
Rust standard library compiled into learners' programs, and the contents of the published
images) is listed on the app's /credits page, generated at build time. The repository's own
licence is not chosen yet; when it is, it will exclude content under courses/ that carries its
own licence.
`

process.exitCode = await Effect.runPromise(
  runCli(process.argv.slice(2), {
    technologies,
    cwd: process.cwd(),
    write: (stream, text) => process[stream].write(`${text}\n`),
    noticeFooter,
  }).pipe(Effect.provide(UpstreamFetchLive)),
)
