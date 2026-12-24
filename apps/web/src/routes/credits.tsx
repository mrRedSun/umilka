/**
 * Credits and licences: public. The works the courses adapt, the fonts, the Rust standard library
 * that is part of every compiled program, the software in the browser bundle, and everything in the
 * two images of this release.
 */
import { createFileRoute } from "@tanstack/react-router"
import { SourceNotice } from "../components/attribution.tsx"
import { PartList } from "../components/part-list.tsx"
import { Page } from "../components/shell.tsx"
import { pageTitle } from "../lib/page-title.ts"
import { call } from "../server/call.ts"
import { GetCredits, type PartCredit } from "../server/contracts.ts"
import { getCredits } from "../server/functions.ts"

export const Route = createFileRoute("/credits")({
  loader: async ({ abortController: { signal } }) => {
    const result = await call(getCredits, GetCredits, {}, { signal })
    if (result.ok) return result.value
    throw new Error("the credits could not be loaded")
  },
  head: () => ({ meta: [{ title: pageTitle("Credits and licences") }] }),
  component: Credits,
})

function Credits() {
  const { sources, packages, images } = Route.useLoaderData()
  const inPrograms = new Set(images?.compiler.filter((part) => part.inPrograms).map(({ name }) => name))
  const isInPrograms = ({ name, within }: PartCredit) => inPrograms.has(within ?? name)
  const programs = images?.compiler.filter(isInPrograms) ?? []
  const compiler = images?.compiler.filter((part) => !isInPrograms(part)) ?? []
  return (
    <Page>
      <h1>Credits and licences</h1>
      <p className="mt-4 text-muted-foreground">
        This site stands on other people's work. Here is whose, and under which terms.
      </p>

      <h2 className="mt-14">Course material</h2>
      {sources.map((source) => (
        <section key={source.url} aria-label={source.title} className="mt-3">
          <SourceNotice source={source} />
        </section>
      ))}
      <p className="mt-3">Each lesson lists the pages it adapts, what changed, and which steps are new.</p>

      <h2 className="mt-14">Fonts</h2>
      <p className="mt-3">
        <a href="https://github.com/github/mona-sans" className="link" rel="noopener noreferrer">
          Mona Sans and Mona Sans Mono
        </a>
        . Copyright 2022 The Mona Sans Project Authors, with Reserved Font Name "Mona". Under the{" "}
        <a href="/licenses/OFL-1.1-Mona-Sans.txt" className="link">
          SIL Open Font License 1.1 of Mona Sans
        </a>
        .
      </p>
      <p className="mt-3">
        <a href="https://github.com/rosettatype/handjet" className="link" rel="noopener noreferrer">
          Handjet
        </a>
        . Copyright 2018 The Handjet Project Authors. Under the{" "}
        <a href="/licenses/OFL-1.1-Handjet.txt" className="link">
          SIL Open Font License 1.1 of Handjet
        </a>
        .
      </p>
      <p className="mt-3">
        This site serves parts of them, with fewer characters and styles, under names of their own as the licence asks.
      </p>
      <h2 className="mt-14">Components</h2>
      <p className="mt-3">
        The buttons, dialogs and other controls began as{" "}
        <a href="https://ui.shadcn.com" className="link" rel="noopener noreferrer">
          shadcn/ui
        </a>
        , copyright 2023 shadcn, under the{" "}
        <a href="/licenses/shadcn-ui.txt" className="link">
          MIT licence
        </a>
        .
      </p>

      <h2 className="mt-14">In the programs you compile</h2>
      <p className="mt-3">
        Every program you run here contains parts of the Rust standard library, copyright the Rust Project contributors.
        It is available under the{" "}
        <a href="/licenses/Apache-2.0.txt" className="link">
          Apache License 2.0
        </a>{" "}
        or the MIT licence.
      </p>
      {images !== null && <PartList parts={programs} />}

      <h2 className="mt-14">Software on this page</h2>
      <p className="mt-3">
        The open-source packages your browser downloads.{" "}
        <a href="/licenses/browser-packages.txt" className="link">
          All their licence texts
        </a>
      </p>
      <PartList parts={packages} />

      <h2 className="mt-14">Software on the server</h2>
      {images === null ? (
        <p className="mt-3">
          This is a development build. A release lists here everything in its two container images.
        </p>
      ) : (
        <>
          <p className="mt-3">
            This site runs from two container images. Whoever may download them finds the source code of their Debian
            packages next to them, under the same version with "-sources" at its end.
          </p>
          <h3 className="mt-8">The app</h3>
          <PartList parts={images.app} />
          <h3 className="mt-8">The compiler</h3>
          <PartList parts={compiler} />
        </>
      )}
    </Page>
  )
}
