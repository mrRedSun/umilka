/**
 * Credits where learners read (CC BY 4.0 3(a), Apache-2.0 4, and COURSE-FORMAT.md, "Attribution
 * and licences"). Which steps are adapted comes from the content; nothing here decides it.
 */
import { Link } from "@tanstack/react-router"
import type { LessonAttribution, SourceCredit } from "@workspace/app"
import { WithCode } from "./with-code.tsx"

/** A link to somebody else's site. */
export const External = ({ href, children }: { readonly href: string; readonly children: string }) => (
  <a href={href} className="link" rel="noopener noreferrer">
    {children}
  </a>
)

const Licence = ({ licence }: { readonly licence: SourceCredit["prose"] }) => (
  <a href={licence.url} className="link">
    {licence.name}
  </a>
)

/** What a work asks for whenever it is adapted, on the course page and the credits page. */
export const SourceNotice = ({ source }: { readonly source: SourceCredit }) => (
  <div className="space-y-3">
    <p>
      Adapted from <External href={source.url}>{source.title}</External> by {source.creator}, at commit{" "}
      <External href={`${source.url}/tree/${source.commit}`}>{source.commit.slice(0, 10)}</External>. Text and images
      are under <Licence licence={source.prose} />, code under <Licence licence={source.code} />.
    </p>
    <p>
      What changed: <WithCode>{source.changes}</WithCode>
    </p>
    <Terms creator={source.creator} />
  </div>
)

const Terms = ({ creator }: { readonly creator: string }) => (
  <p>
    This is an independent adaptation, not affiliated with or endorsed by {creator}. The material is provided as is,
    without warranties; the licences say so in full.
  </p>
)

const list = (titles: ReadonlyArray<string>) => titles.join(", ")

const AllCredits = () => (
  <Link to="/credits" className="link">
    Credits and licences
  </Link>
)

/**
 * One line with what both licences want seen: the work, who made it, the licences, and that it was changed.
 * The rest is a click away: each page with its copyright and its changes, and the terms.
 */
export const LessonCredits = ({ attribution }: { readonly attribution: LessonAttribution | null }) => (
  <section aria-labelledby="credits-title" className="relative">
    <h2 id="credits-title" className="sr-only">
      Where this lesson comes from
    </h2>
    {attribution === null ? (
      <p>
        Every step was written for this course. <AllCredits />
      </p>
    ) : (
      <>
        <p className="max-w-2xl">
          Adapted, with changes, from <External href={attribution.source.url}>{attribution.source.title}</External> by{" "}
          {attribution.source.creator}. Text: <Licence licence={attribution.source.prose} />, code:{" "}
          <Licence licence={attribution.source.code} />.
        </p>
        <details className="fold">
          <summary className="font-semibold text-foreground">What changed</summary>
          <div className="max-w-2xl space-y-3 pb-3">
            <ul className="space-y-2">
              {attribution.pages.map((page) => (
                <li key={page.path}>
                  {list(page.steps)}: <External href={page.url}>{page.path}</External>. {page.copyright},{" "}
                  <Licence licence={page.licence} />. Changed: <WithCode>{page.changes}</WithCode>
                </li>
              ))}
            </ul>
            <p>Each file of code in these steps says what changed in it.</p>
            {attribution.originalSteps.length > 0 && (
              <p>Written for this course and adapted from nothing: {list(attribution.originalSteps)}.</p>
            )}
            <Terms creator={attribution.source.creator} />
            <p>
              <AllCredits />
            </p>
          </div>
        </details>
      </>
    )}
  </section>
)
