/**
 * Credits and licences: public. The works the courses adapt, the fonts, the Rust standard library
 * that is part of every compiled program, the software in the browser bundle, and everything in the
 * two images of this release.
 */
import { createFileRoute } from "@tanstack/react-router"
import { SourceNotice } from "../components/attribution.tsx"
import { PartList } from "../components/part-list.tsx"
import { type PageSection, SectionedPage } from "../components/sectioned-page.tsx"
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
    <SectionedPage
      title="Credits and licences"
      intro={
        <p className="mt-2 max-w-prose text-muted-foreground">
          This site stands on other people's work. Here is whose, and under which terms.
        </p>
      }
      sections={[
        {
          id: "courses",
          title: "Course material",
          about: "Each lesson lists the pages it adapts, what changed, and which steps are new.",
          content: (
            <div className="space-y-6">
              {sources.map((source) => (
                <section key={source.url} aria-label={source.title} className="max-w-prose">
                  <SourceNotice source={source} />
                </section>
              ))}
            </div>
          ),
        },
        {
          id: "fonts",
          title: "Fonts",
          about:
            "This site serves parts of them, with fewer characters and styles, under names of their own as the licence asks.",
          content: <Fonts />,
        },
        { id: "components", title: "Components", content: <Components /> },
        {
          id: "programs",
          title: "In the programs you compile",
          about: (
            <>
              Every program you run here contains parts of the Rust standard library, copyright the Rust Project
              contributors. It is available under the <Text href="/licenses/Apache-2.0.txt">Apache License 2.0</Text> or
              the MIT licence.
            </>
          ),
          content: images !== null && <PartList parts={programs} />,
        },
        {
          id: "browser",
          title: "Software on this page",
          about: (
            <>
              The open-source packages your browser downloads.{" "}
              <Text href="/licenses/browser-packages.txt">All their licence texts</Text>
            </>
          ),
          content: <PartList parts={packages} />,
        },
        ...serverSections(images, compiler),
      ]}
    />
  )
}

type Images = ReturnType<typeof Route.useLoaderData>["images"]

const serverSections = (images: Images, compiler: ReadonlyArray<PartCredit>): ReadonlyArray<PageSection> =>
  images === null
    ? [
        {
          id: "server",
          title: "Software on the server",
          about: "This is a development build. A release lists here everything in its two container images.",
          content: null,
        },
      ]
    : [
        {
          id: "server",
          title: "Software on the server",
          about:
            'This site runs from two container images. Whoever may download them finds the source code of their Debian packages next to them, under the same version with "-sources" at its end.',
          content: (
            <>
              <h3>The app</h3>
              <PartList parts={images.app} />
            </>
          ),
        },
        {
          id: "compiler",
          title: "Software in the compiler",
          about: "The second image, which builds the programs.",
          content: <PartList parts={compiler} />,
        },
      ]

/** The text of a licence, on this site. */
const Text = ({ href, children }: { readonly href: string; readonly children: string }) => (
  <a href={href} className="link">
    {children}
  </a>
)

const Work = ({ href, children }: { readonly href: string; readonly children: string }) => (
  <a href={href} className="link" rel="noopener noreferrer">
    {children}
  </a>
)

const Fonts = () => (
  <div className="max-w-prose space-y-3">
    <p>
      <Work href="https://github.com/github/mona-sans">Mona Sans and Mona Sans Mono</Work>. Copyright 2022 The Mona Sans
      Project Authors, with Reserved Font Name "Mona". Under the{" "}
      <Text href="/licenses/OFL-1.1-Mona-Sans.txt">SIL Open Font License 1.1 of Mona Sans</Text>.
    </p>
    <p>
      <Work href="https://github.com/rosettatype/handjet">Handjet</Work>. Copyright 2018 The Handjet Project Authors.
      Under the <Text href="/licenses/OFL-1.1-Handjet.txt">SIL Open Font License 1.1 of Handjet</Text>.
    </p>
  </div>
)

const Components = () => (
  <p className="max-w-prose">
    The buttons, dialogs and other controls began as <Work href="https://ui.shadcn.com">shadcn/ui</Work>, copyright 2023
    shadcn, under the <Text href="/licenses/shadcn-ui.txt">MIT licence</Text>.
  </p>
)
