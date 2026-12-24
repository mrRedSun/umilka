/**
 * The one form of this site: labels above fields, two lines under each for its hint or what is wrong
 * with it, and a line above the button for what is wrong with the whole. Room for both is kept, so
 * nothing jumps.
 *
 * A field is checked when it is left with something in it, and all of them when the form is sent. The
 * words go as soon as what is typed is right. After a refusal the focus is on the first problem. The
 * fields hold their own text, so what is typed before the page is live counts too.
 */
import {
  type ChangeEvent,
  type ComponentProps,
  createContext,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
  use,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { cn } from "../lib/cn.ts"
import { StateIcon } from "./state.tsx"
import { Button, type ButtonVariant } from "./ui/button.tsx"
import { Input } from "./ui/input.tsx"
import { SameRoom } from "./ui/same-room.tsx"

/** What is wrong, in words, by the name of the field. `form` is about all of it. */
export type Problems = Readonly<Record<string, string>>

/** What the page can tell by itself, by the name of the field: the problem, or null. */
export type Checks = Readonly<Record<string, (value: string) => string | null>>

const problemsIn = (data: FormData, checks: Checks): Problems =>
  Object.fromEntries(
    [...data].flatMap(([name, value]) => {
      const problem = checks[name]?.(String(value)) ?? null
      return problem === null ? [] : [[name, problem]]
    }),
  )
const none: Checks = {}

/** The last resort: a call and going to the next page have shorter limits and better words of their own. */
const sendWithinMs = 60_000

const ProblemsContext = createContext<Problems>({})

export const Form = ({
  send,
  submit,
  submitVariant = "primary",
  checks = none,
  children,
  more,
  className,
}: {
  /** Asked only when every check has passed. Resolves to what is wrong, or null when it worked. */
  readonly send: (values: (name: string) => string) => Promise<Problems | null>
  readonly submit: string
  /** Not "primary" where the page has another one, nor for what takes something away. */
  readonly submitVariant?: ButtonVariant
  readonly checks?: Checks
  readonly children?: ReactNode
  /** Beside the button. */
  readonly more?: ReactNode
  readonly className?: string
}) => {
  const [problems, setProblems] = useState<Problems>({})
  /** Counted, because the focus moves after a refusal and not whenever a problem comes or goes. */
  const [refusals, setRefusals] = useState(0)
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const general = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (refusals === 0) return
    const field = form.current?.querySelector<HTMLInputElement>("[aria-invalid=true]")
    if (field == null) return general.current?.focus()
    field.focus()
    field.select()
  }, [refusals])

  const refuse = (found: Problems) => {
    setProblems(found)
    if (Object.keys(found).length > 0) setRefusals((before) => before + 1)
  }
  const checkOne = ({ name, value }: HTMLInputElement) => {
    const problem = checks[name]?.(value) ?? null
    setProblems(({ [name]: _before, ...others }) => (problem === null ? others : { ...others, [name]: problem }))
  }
  const onChange = ({ target }: ChangeEvent<HTMLFormElement>) => {
    if (target instanceof HTMLInputElement && problems[target.name] !== undefined) checkOne(target)
  }
  const onBlur = ({ target }: FocusEvent<HTMLFormElement>) => {
    const isNew = target instanceof HTMLInputElement && target.value !== "" && problems[target.name] === undefined
    if (isNew) checkOne(target)
  }

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const wrong = problemsIn(data, checks)
    if (Object.keys(wrong).length > 0) return refuse(wrong)
    setBusy(true)
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<Problems>((resolve) => {
      timer = setTimeout(resolve, sendWithinMs, {
        form: "This is taking too long. Reload the page to see whether it worked, then try again.",
      })
    })
    try {
      refuse((await Promise.race([send((name) => String(data.get(name) ?? "")), late])) ?? {})
    } catch (cause) {
      refuse({ form: "Something went wrong on this page. Reload it and try again." })
      // For the browser's console: nothing expected throws here.
      reportError(cause)
    } finally {
      clearTimeout(timer)
      setBusy(false)
    }
  }

  return (
    // `post`, so that a browser that sends the form before the page is live never writes it into the
    // address bar. The server refuses such a request.
    <form
      ref={form}
      method="post"
      noValidate
      onSubmit={onSubmit}
      onChange={onChange}
      onBlur={onBlur}
      className={cn("mt-6 max-w-md", className)}
    >
      <ProblemsContext value={problems}>{children}</ProblemsContext>
      <p
        ref={general}
        role="alert"
        tabIndex={-1}
        className="mt-1 flex min-h-14 items-center gap-2 py-2 font-semibold text-destructive leading-snug outline-none"
      >
        {problems.form !== undefined && <StateIcon is="failed" />}
        {problems.form}
      </p>
      <div className="flex flex-wrap items-center gap-x-11 gap-y-3">
        <Button type="submit" variant={submitVariant} inactive={busy} aria-busy={busy || undefined}>
          {submit}
        </Button>
        {/* Its words begin where the button does when it has a line of its own. */}
        {more != null && more !== false && <div className="-mx-5">{more}</div>}
      </div>
    </form>
  )
}

type FieldProps = Omit<
  ComponentProps<typeof Input>,
  "id" | "className" | "end" | "aria-invalid" | "aria-describedby"
> & {
  readonly name: string
  readonly label: string
  readonly hint?: string
}

export const Field = ({ label, name, hint, type, ...input }: FieldProps) => {
  const id = useId()
  const problem = use(ProblemsContext)[name]
  const [shown, setShown] = useState(false)
  const secret = type === "password"
  return (
    <div className="mt-2">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <Input
        id={id}
        name={name}
        type={secret && shown ? "text" : type}
        aria-invalid={problem === undefined ? undefined : true}
        aria-describedby={`${id}-about`}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="mt-1.5"
        {...input}
        end={
          secret && (
            <Button
              variant="quiet"
              size="inline"
              className="mx-3.5"
              aria-label={`Show ${label.toLowerCase()}`}
              aria-pressed={shown}
              onClick={() => setShown(!shown)}
            >
              <SameRoom widest="Show">{shown ? "Hide" : "Show"}</SameRoom>
            </Button>
          )
        }
      />
      <p
        id={`${id}-about`}
        className={cn(
          "mt-1.5 min-h-[2.75em] leading-snug",
          problem === undefined ? "text-muted-foreground" : "font-semibold text-destructive",
        )}
      >
        {problem ?? hint}
      </p>
    </div>
  )
}

/**
 * Tells a password manager whose password this is, where the page knows it already. Not hidden by an
 * attribute, because managers skip fields that are.
 */
export const KnownUsername = ({ username }: { readonly username: string }) => (
  <input
    name="username"
    type="text"
    autoComplete="username"
    value={username}
    readOnly
    tabIndex={-1}
    aria-hidden="true"
    className="sr-only"
  />
)
