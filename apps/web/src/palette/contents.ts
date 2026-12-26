/** The names of the learner's lessons and steps, loaded when the palette opens for the first time. */
import type { CourseContents } from "@workspace/app"
import { useCallback, useEffect, useState } from "react"
import { generalWords } from "../account/words.ts"
import { call } from "../server/call.ts"
import { GetContents } from "../server/contracts.ts"
import { getContents } from "../server/functions.ts"
import { keepContents, keptContents } from "./kept.ts"

type Contents =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Loaded"; readonly courses: ReadonlyArray<CourseContents> }
  | { readonly _tag: "Failed"; readonly words: string }

export const useContents = (signedIn: boolean) => {
  // Another learner gets another page (account/enter.ts).
  const [kept] = useState(keptContents)
  const [contents, setContents] = useState<Contents>(
    kept === null && signedIn ? { _tag: "Loading" } : { _tag: "Loaded", courses: kept ?? [] },
  )
  const load = useCallback(async () => {
    setContents({ _tag: "Loading" })
    const result = await call(getContents, GetContents, {})
    if (result.ok) keepContents(result.value)
    setContents(
      result.ok ? { _tag: "Loaded", courses: result.value } : { _tag: "Failed", words: generalWords(result.error) },
    )
  }, [])
  useEffect(() => {
    if (signedIn && kept === null) void load()
  }, [signedIn, kept, load])
  return { contents, load }
}
