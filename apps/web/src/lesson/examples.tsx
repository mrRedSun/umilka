/**
 * The examples of an explainer, and which of them its text is about. Each stands in the document at its place
 * in the text. In a wide window lesson.css puts them all beside the text, and only one of them is seen: the
 * one the learner chose, pointed at, or scrolled to.
 */
import type { CodeBlock, Doc } from "@workspace/domain"
import { codeBlocksIn } from "@workspace/domain"
import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { CodeInText, type CodeLink, itemView, type List } from "../components/doc.tsx"
import { SameRoom } from "../components/ui/same-room.tsx"
import { TabStrip } from "../components/ui/tabs.tsx"
import type { Box } from "../editor/editor.ts"
import { cn } from "../lib/cn.ts"
import { CodeBlockView } from "./code-block.tsx"
import { Example } from "./example.tsx"
import { sameThread, type Thread, useThread } from "./thread.tsx"

/** Where a thread ends: the code it is about, as it is now. */
export interface Found {
  readonly thread: Thread
  /** Null when the learner took the code out, undefined for a link to the whole example. */
  readonly line: number | null | undefined
  /** In the window, or null when it cannot be seen. */
  readonly box: () => Box | null
}

interface Examples {
  readonly several: boolean
  /** The one beside the text. */
  readonly active: number
  readonly choose: (index: number) => void
  readonly thread: Thread | null
  readonly found: Found | null
  readonly report: (found: Found) => void
  /** The code in an editor was drawn again, so the thread has to be, too. */
  readonly moved: RefObject<() => void>
}
const Context = createContext<Examples | null>(null)
export const useExamples = (): Examples => {
  const examples = useContext(Context)
  if (examples === null) throw new Error("there are no examples around this")
  return examples
}

export const exampleName = (index: number, several: boolean): string => (several ? `Example ${index + 1}` : "Example")
export const exampleId = (index: number): string => `example-${index + 1}`

/** Those in "More to explore" stay there, or they would take the place of what the text is about. */
export const examplesIn = (doc: Doc): ReadonlyArray<CodeBlock> =>
  codeBlocksIn(doc.filter(({ _tag }) => _tag !== "Details"))

/** From this width the examples stand beside the text (lesson.css), and one of them is seen. */
const wide = "(min-width: 68.75rem)"
export const areBeside = (): boolean => window.matchMedia(wide).matches
export const useBeside = (): boolean =>
  useSyncExternalStore(
    (changed) => {
      const width = window.matchMedia(wide)
      width.addEventListener("change", changed)
      return () => width.removeEventListener("change", changed)
    },
    areBeside,
    () => false,
  )

/** Which example the text on screen is about: from the paragraph above its place to the next one's. */
const sectionAt = (reading: HTMLElement): number => {
  const { top, height } = reading.getBoundingClientRect()
  const far = reading.scrollHeight - reading.clientHeight
  // At the top of the text the first line decides, at its end the last one.
  const line = top + height * (far === 0 ? 0 : reading.scrollTop / far)
  const starts = [...reading.querySelectorAll(".example-place")].map((place) => {
    const before = place.previousElementSibling
    return (before?.tagName === "P" ? before : place).getBoundingClientRect().top
  })
  return Math.max(starts.filter((start) => start <= line).length - 1, 0)
}

/** Everything about the examples of one text. Render `provide` around the text and what stands beside it. */
export const useExamplesOf = (body: Doc) => {
  const blocks = useMemo(() => codeBlocksIn(body), [body])
  const shown = useMemo(() => examplesIn(body), [body])
  const several = shown.length > 1
  const [active, setActive] = useState(0)
  const [found, setFound] = useState<Found | null>(null)
  const moved = useRef(() => {})

  /** The left side, which scrolls. */
  const reading = useRef<HTMLElement>(null)
  const section = useRef(0)
  useEffect(() => {
    const scrolls = reading.current
    if (scrolls === null || !several) return
    const follow = () => {
      const next = sectionAt(scrolls)
      if (next === section.current) return
      section.current = next
      setActive(next)
    }
    scrolls.addEventListener("scroll", follow, { passive: true })
    return () => scrolls.removeEventListener("scroll", follow)
  }, [several])

  const { thread, isHeld } = useThread(reading, active)
  const pointsAt = thread?.example
  useEffect(() => {
    if (pointsAt !== undefined) setActive(pointsAt)
  }, [pointsAt])

  const choose = useCallback((index: number) => {
    setActive(index)
    const place = reading.current?.querySelectorAll(".example-place")[index]
    place?.scrollIntoView({ block: "nearest" })
    // The text went there because of this example. Which one it is about by itself is asked at the next scroll.
    if (reading.current !== null) section.current = sectionAt(reading.current)
  }, [])

  const examples: Examples = {
    ...{ several, active, choose, thread, moved },
    found: found !== null && sameThread(found.thread, thread) ? found : null,
    report: setFound,
  }

  const parts: CodeInText = useMemo(() => {
    const indexOf = (block: number) => shown.indexOf(blocks[block] as CodeBlock)
    const keyOf = ({ block, code }: CodeLink): string | null => {
      const index = indexOf(block)
      return index < 0 ? null : threadKey(index, code)
    }
    return {
      program: (block) => {
        const index = shown.indexOf(block)
        return index < 0 ? <CodeBlockView block={block} /> : <PlacedExample block={block} index={index} />
      },
      link: (link, words) => {
        const key = keyOf(link)
        return key === null ? (
          words
        ) : (
          <a href={`#${exampleId(indexOf(link.block))}`} className="code-link" data-thread={key}>
            {words}
          </a>
        )
      },
      list: (list) => tokenList(list, keyOf),
    }
  }, [blocks, shown])

  return {
    several,
    reading,
    found: examples.found,
    moved,
    said: isHeld && examples.found !== null ? wordsOf(examples.found, several) : "",
    provide: (children: ReactNode) => (
      <Context value={examples}>
        <CodeInText value={parts}>{children}</CodeInText>
      </Context>
    ),
    tabs: several && (
      <TabStrip
        label="Examples"
        active={String(active)}
        onSelect={(value) => choose(Number(value))}
        className="example-tabs on-code"
        tabs={shown.map((_, index) => ({
          value: String(index),
          // The open one is bold, which is wider.
          content: (
            <span className="font-sans">
              <SameRoom widest={<b className="font-semibold">{exampleName(index, true)}</b>}>
                {exampleName(index, true)}
              </SameRoom>
            </span>
          ),
        }))}
      />
    ),
  }
}

const threadKey = (index: number, code: string | null) => (code === null ? `${index}` : `${index}:${code}`)

const wordsOf = ({ thread, line }: Found, several: boolean): string => {
  const name = several ? exampleName(thread.example, true) : "The example"
  if (line === null) return `${name} does not have this code any more.`
  return line === undefined ? `${name} is shown.` : `${name}, line ${line}.`
}

/** In a wide window the example itself is beside the text, so its place in the text says where it went. */
const PlacedExample = ({ block, index }: { readonly block: CodeBlock; readonly index: number }) => {
  const { several, active, choose } = useExamples()
  const isActive = active === index
  return (
    <>
      {several && (
        <button
          type="button"
          className={cn("example-place", isActive && "is-shown")}
          aria-current={isActive ? "true" : undefined}
          onClick={() => choose(index)}
        >
          {exampleName(index, several)}
          <span className="font-normal text-muted-foreground">{isActive ? "Shown beside" : "Show"}</span>
        </button>
      )}
      <Example block={block} index={index} />
    </>
  )
}

/** Longer code would leave no room for the sentence beside it. */
const longestToken = 18

/** A list in which every point is about one short piece of code, as a table of code and what it means. */
const tokenList = ({ ordered, items }: List, keyOf: (link: CodeLink) => string | null): ReactNode => {
  if (ordered) return null
  const rows = items.map((item) => {
    const links = item.flatMap((block) =>
      block._tag === "Paragraph" ? block.children.filter((inline) => inline._tag === "CodeLink") : [],
    )
    const [link, ...more] = links
    const key = link === undefined || more.length > 0 ? null : keyOf(link)
    return link?.code == null || link.code.length > longestToken || key === null ? null : { item, key, code: link.code }
  })
  if (rows.includes(null)) return null
  return (
    <ul className="parts">
      {rows.map(
        (row) =>
          row !== null && (
            <li key={row.key} className="part" data-thread={row.key}>
              {/* The sentence says it too. */}
              <code aria-hidden="true">{row.code}</code>
              <span>{itemView(row.item)}</span>
            </li>
          ),
      )}
    </ul>
  )
}
