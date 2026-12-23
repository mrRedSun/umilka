/**
 * Credits where learners read (CC BY 4.0 3(a), Apache-2.0 4, and COURSE-FORMAT.md, "Attribution
 * and licences"). Which steps are adapted comes from the content; nothing here decides it.
 */
import type { LessonAttribution, SourceCredit } from "@workspace/app"
import { WithCode } from "./with-code.tsx"

const External = ({ href, children }: { readonly href: string; readonly children: string }) => (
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

export const LessonCredits = ({ attribution }: { readonly attribution: LessonAttribution | null }) => (
  <section aria-labelledby="credits-title" className="text-muted-foreground text-sm">
    <h2 id="credits-title" className="font-semibold text-foreground">
      Where this lesson comes from
    </h2>
    {attribution === null ? (
      <p className="mt-2">Every step was written for this course.</p>
    ) : (
      <div className="mt-2 space-y-3">
        <p>
          Parts are adapted from <External href={attribution.source.url}>{attribution.source.title}</External> by{" "}
          {attribution.source.creator}. Code in adapted steps is under <Licence licence={attribution.source.code} />,
          and each file says what changed.
        </p>
        <ul className="space-y-2">
          {attribution.pages.map((page) => (
            <li key={page.path}>
              {list(page.steps)}: <External href={page.url}>{page.path}</External>. {page.copyright},{" "}
              <Licence licence={page.licence} />. Changed: <WithCode>{page.changes}</WithCode>
            </li>
          ))}
        </ul>
        {attribution.originalSteps.length > 0 && (
          <p>Written for this course and adapted from nothing: {list(attribution.originalSteps)}.</p>
        )}
        <Terms creator={attribution.source.creator} />
      </div>
    )}
  </section>
)
