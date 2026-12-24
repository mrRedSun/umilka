/**
 * `pnpm content <command>`: the composition root of the content CLI. It is the one place that
 * knows both the compiler and the technology registry.
 */
import { runCli, UpstreamFetchLive } from "@workspace/content"
import { Effect, Redacted } from "effect"
import { technologies } from "../src/technologies.ts"

const noticeFooter = `
Test fixtures
-------------

packages/content/test/fixtures/upstream holds unmodified pages of Comprehensive Rust, recorded
to test \`content upstream\` offline. Its README names their source, commit and licences.

Fonts
-----

The app serves subsets of three fonts, under other names and under the SIL Open Font License 1.1.
tools/fonts/subset.py makes them from the official releases.
Mona Sans and Mona Sans Mono: Copyright 2022 The Mona Sans Project Authors
(https://github.com/github/mona-sans), with Reserved Font Name "Mona" (LICENSES/OFL-1.1-Mona-Sans.txt).
Handjet: Copyright 2018 The Handjet Project Authors (https://github.com/rosettatype/Handjet/)
(LICENSES/OFL-1.1-Handjet.txt).

Components
----------

The components in apps/web/src/components/ui are adapted from shadcn/ui, copyright (c) 2023 shadcn,
under the MIT licence (LICENSES/shadcn-ui.txt).

Compile sandbox
---------------

The compiler image contains nsjail (Copyright Google LLC, Apache-2.0) with Kafel (Copyright Google
LLC, Apache-2.0) and Protocol Buffers (Copyright Google Inc., BSD-3-Clause), built unmodified.
deploy/compiler/seccomp.json is adapted from Docker's default profile (github.com/moby/profiles, commit
9ee3204f, Apache-2.0): it allows five more calls and fewer sockets. Apache-2.0 is in
LICENSES/Apache-2.0.txt.

Software
--------

Open-source software distributed with the application (npm packages in the browser bundle, the
Rust standard library compiled into learners' programs, and the contents of the published
images) is listed on the app's /credits page, generated at build time. The same lists, with every
licence text, are in the images: /app/notices/app.json and /app/notices/compiler.json in the app's,
/opt/notices/compiler.json in the compiler's.

The images contain packages of Debian, unmodified, some of them under the GNU GPL, the GNU LGPL or
the Mozilla Public License. The source code of all of them is in the same registry, in the same
packages as the images, under the image's tag with "-sources" at its end.

The repository's own licence is not chosen yet; when it is, it will exclude content under courses/
that carries its own licence.
`

const { COMPILER_URL: url, COMPILER_TOKEN: token } = process.env

process.exitCode = await Effect.runPromise(
  runCli(process.argv.slice(2), {
    technologies,
    cwd: process.cwd(),
    write: (stream, text) => process[stream].write(`${text}\n`),
    noticeFooter,
    sandbox: url && token ? { url, token: Redacted.make(token) } : null,
  }).pipe(Effect.provide(UpstreamFetchLive)),
)
