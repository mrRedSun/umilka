/**
 * The one form of this site: labels above fields, two lines under each for its hint or what is wrong
 * with it, and a line above the button for what is wrong with the whole. Room for both is kept, so
 * nothing jumps. After a refusal the focus is on the problem.
 */
import {
  type ComponentProps,
  createContext,
  type FormEvent,
  type ReactNode,
  use,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { cn } from "../lib/cn.ts"
import { Button } from "./ui/button.tsx"

/** What is wrong, in words, by the name of the field. `form` is about all of it. */
export type Problems = Readonly<Record<string, string>>

/** The last resort: a call and going to the next page have shorter limits and better words of their own. */
const sendWithinMs = 60_000

const ProblemsContext = createContext<Problems>({})

export const Form = ({
  send,
  submit,
  children,
  more,
  className,
}: {
  /** Resolves to what is wrong, or null when it worked. */
  readonly send: (values: (name: string) => string) => Promise<Problems | null>
  readonly submit: string
  readonly children: ReactNode
  /** Beside the button. */
  readonly more?: ReactNode
  readonly className?: string
}) => {
  const [problems, setProblems] = useState<Problems>({})
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const general = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (Object.keys(problems).length === 0) return
    const field = form.current?.querySelector<HTMLInputElement>("[aria-invalid=true]")
    if (field == null) return general.current?.focus()
    field.focus()
    field.select()
  }, [problems])

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    setBusy(true)
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<Problems>((resolve) => {
      timer = setTimeout(resolve, sendWithinMs, {
        form: "This is taking too long. Reload the page to see whether it worked, then try again.",
      })
    })
    try {
      setProblems((await Promise.race([send((name) => String(data.get(name) ?? "")), late])) ?? {})
    } catch (cause) {
      setProblems({ form: "Something went wrong on this page. Reload it and try again." })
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
    <form ref={form} method="post" noValidate onSubmit={onSubmit} className={cn("mt-6 max-w-md", className)}>
      <ProblemsContext value={problems}>{children}</ProblemsContext>
      <p
        ref={general}
        role="alert"
        tabIndex={-1}
        className="mt-1 flex min-h-12 items-center text-destructive text-sm outline-none"
      >
        {problems.form}
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button type="submit" variant="primary" inactive={busy} aria-busy={busy || undefined}>
          {submit}
        </Button>
        {more}
      </div>
    </form>
  )
}

type FieldProps = Omit<ComponentProps<"input">, "id" | "className" | "aria-invalid" | "aria-describedby"> & {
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
      <div className="mt-1 flex items-stretch rounded border border-border-strong bg-background focus-within:outline-2 focus-within:outline-ring focus-within:outline-offset-2 has-aria-invalid:border-destructive">
        <input
          id={id}
          name={name}
          type={secret && shown ? "text" : type}
          aria-invalid={problem === undefined ? undefined : true}
          aria-describedby={`${id}-about`}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="h-11 min-w-0 flex-1 rounded bg-transparent px-3 outline-none"
          {...input}
        />
        {secret && (
          <Button
            variant="quiet"
            size="small"
            className="h-auto"
            aria-label={`Show ${label.toLowerCase()}`}
            aria-pressed={shown}
            onClick={() => setShown(!shown)}
          >
            {shown ? "Hide" : "Show"}
          </Button>
        )}
      </div>
      <p
        id={`${id}-about`}
        className={cn("mt-1 min-h-10 text-sm/5", problem === undefined ? "text-muted-foreground" : "text-destructive")}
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
