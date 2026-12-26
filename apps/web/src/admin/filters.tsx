/**
 * What narrows a list down. The address has it, so a reload, "back" and the links between pages keep it;
 * the fields have what is being typed. Enter does not wait for the pause.
 */
import { useRouter, useRouterState } from "@tanstack/react-router"
import { createContext, type ReactNode, use, useEffect, useId, useRef, useState } from "react"
import { Spinner } from "../components/state.tsx"
import { Input } from "../components/ui/input.tsx"
import { NativeSelect } from "../components/ui/native-select.tsx"
import { usePageActions } from "../palette/page-actions.ts"
import { longestFilter } from "../server/contracts.ts"
import { watchTyping } from "./typing.ts"

/** By the name of the field. Empty: it leaves nothing out. */
type Values = Readonly<Record<string, string>>

const ValuesContext = createContext<Values>({})

export const Filters = ({
  label,
  values,
  apply,
  found,
  children,
}: {
  /** What it is for. The palette offers it too, and then the first field has the focus. */
  readonly label: string
  /** What the address says. */
  readonly values: Values
  /** Puts what the fields say into the address. */
  readonly apply: (value: (name: string) => string) => void
  /** How much there is, in words. Screen readers say it when it changes. */
  readonly found: string
  readonly children: ReactNode
}) => {
  const { history } = useRouter()
  const form = useRef<HTMLFormElement>(null)
  const typing = useRef<ReturnType<typeof watchTyping>>(null)
  const latest = useRef(apply)
  const address = JSON.stringify(values)

  const loading = useRouterState({ select: ({ isLoading }) => isLoading })
  usePageActions([{ title: label, run: () => form.current?.querySelector("input")?.focus() }])

  const typed = (name: string) => String(new FormData(form.current ?? undefined).get(name) ?? "").trim()
  useEffect(() => {
    latest.current = apply
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: `values` only for what was typed before the page was live
  useEffect(() => {
    const watched = watchTyping(history, () => latest.current(typed))
    typing.current = watched
    if (Object.entries(values).some(([name, value]) => typed(name) !== value)) watched.changed()
    return watched.end
  }, [history])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `address` stands for `values`, which are new each time
  useEffect(() => {
    if (!typing.current?.behind()) return
    typing.current.stop()
    for (const [name, value] of Object.entries(values)) {
      const field = form.current?.elements.namedItem(name)
      if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = value
    }
  }, [address])

  return (
    <search className="mt-5 grid gap-x-10 gap-y-3 md:flex md:flex-wrap md:items-end md:justify-between">
      <form
        ref={form}
        aria-label={label}
        autoComplete="off"
        onChange={() => typing.current?.changed()}
        onSubmit={(event) => {
          event.preventDefault()
          typing.current?.goNow()
        }}
        className="flex min-w-0 flex-1 flex-wrap gap-x-6 gap-y-4"
      >
        <ValuesContext value={values}>{children}</ValuesContext>
      </form>
      <div className="flex items-center gap-3 text-muted-foreground md:min-h-11">
        {loading && (
          <span className="comes-late">
            <Spinner />
          </span>
        )}
        <p role="status" className="wrap-anywhere">
          {found}
        </p>
      </div>
    </search>
  )
}

/** The field owns its text from the first moment on. */
const useFirst = (name: string): string => {
  const value = use(ValuesContext)[name]
  return useState(value)[0] ?? ""
}

const Labelled = ({ label, children }: { readonly label: string; readonly children: (id: string) => ReactNode }) => {
  const id = useId()
  return (
    <div className="w-full sm:w-auto sm:max-w-xs sm:flex-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <div className="mt-1.5">{children(id)}</div>
    </div>
  )
}

export const TextFilter = ({ name, label }: { readonly name: string; readonly label: string }) => {
  const first = useFirst(name)
  return (
    <Labelled label={label}>
      {(id) => (
        <Input
          id={id}
          name={name}
          type="search"
          defaultValue={first}
          maxLength={longestFilter}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      )}
    </Labelled>
  )
}

export const ChoiceFilter = ({
  name,
  label,
  all,
  choices,
}: {
  readonly name: string
  readonly label: string
  /** The choice that leaves nothing out. */
  readonly all: string
  readonly choices: ReadonlyArray<readonly [value: string, words: string]>
}) => {
  const first = useFirst(name)
  return (
    <Labelled label={label}>
      {(id) => (
        <NativeSelect id={id} name={name} defaultValue={first}>
          <option value="">{all}</option>
          {choices.map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </NativeSelect>
      )}
    </Labelled>
  )
}
