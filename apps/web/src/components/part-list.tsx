/** Other people's work in something we distribute. What a part has inside it is folded away. */
import type { PartCredit } from "../server/contracts.ts"

const Row = ({ part: { name, version, licence, url } }: { readonly part: PartCredit }) => (
  <div className="flex justify-between gap-4 py-2">
    <span className="min-w-0 [overflow-wrap:anywhere]">
      {name} <span className="text-muted-foreground">{version}</span>
    </span>
    <a
      href={url}
      className="link max-w-1/2 shrink-0 text-right"
      aria-label={`Licence of ${name} ${version}: ${licence}`}
    >
      {licence}
    </a>
  </div>
)

const key = ({ url }: PartCredit) => url

export const PartList = ({ parts }: { readonly parts: ReadonlyArray<PartCredit> }) => {
  const outer = parts.filter(({ within }) => within === undefined)
  const inside = (name: string) => parts.filter(({ within }) => within === name)
  return (
    <ul className="grid items-start gap-x-14 2xl:grid-cols-2">
      {outer.map((part) => {
        const more = inside(part.name)
        return (
          <li key={key(part)} className="border-border border-b">
            <Row part={part} />
            {more.length > 0 && (
              <details className="fold pb-1">
                <summary className="text-muted-foreground">
                  {more.length} more in {part.name}
                </summary>
                <ul className="mb-2 ml-5">
                  {more.map((inner) => (
                    <li key={key(inner)} className="border-border border-t">
                      <Row part={inner} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        )
      })}
    </ul>
  )
}
