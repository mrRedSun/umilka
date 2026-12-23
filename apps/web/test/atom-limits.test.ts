/** What Atom does by default where the lesson page needs something else. */
import { RegistryContext, useAtomValue } from "@effect/atom-react"
import { Effect, Exit } from "effect"
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity"
import { createElement, use } from "react"
import { renderToString } from "react-dom/server"
import { expect, it } from "vitest"

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** A write that takes 30 ms and says how it ended. */
const makeWrite = (options?: { readonly concurrent: boolean }) => {
  const ended: Array<string> = []
  const write = Atom.fn(
    (name: string) =>
      Effect.as(Effect.sleep(30), `answer to ${name}`).pipe(
        Effect.onExit((exit) => Effect.sync(() => ended.push(`${name} ${Exit.isSuccess(exit) ? "done" : "aborted"}`))),
      ),
    options,
  )
  const registry = AtomRegistry.make()
  const send = (name: string) => {
    registry.set(write, name)
    // What useAtomSet does with mode "promise".
    return Effect.runPromise(AtomRegistry.getResult(registry, write, { suspendOnWaiting: true }))
  }
  return { write, registry, send, ended }
}

it("a write is aborted when the component that started it goes away", async () => {
  const { write, registry, ended } = makeWrite()
  const unmount = registry.mount(write)
  registry.set(write, "progress")
  unmount()
  await pause(60)
  expect(ended).toEqual(["progress aborted"])
})

it("a second write aborts the first", async () => {
  const { write, registry, ended } = makeWrite()
  registry.mount(write)
  registry.set(write, "one")
  registry.set(write, "two")
  await pause(60)
  expect(ended).toEqual(["one aborted", "two done"])
})

it("with `concurrent` both are done, and the second caller gets the first one's answer", async () => {
  const { write, registry, send, ended } = makeWrite({ concurrent: true })
  registry.mount(write)
  const [, second] = await Promise.all([send("one"), send("two")])
  expect(ended).toEqual(["one done", "two done"])
  expect(second).toBe("answer to one")
})

it("`optimistic` asks the server for everything again after a write that worked", async () => {
  let asked = 0
  const lesson = Atom.make(Effect.sync(() => ++asked))
  const shown = Atom.optimistic(lesson)
  const write = Atom.optimisticFn(shown, {
    reducer: (_, _input: undefined) => AsyncResult.success(100),
    fn: Atom.fn(() => Effect.sleep(5)),
  })
  const registry = AtomRegistry.make()
  registry.mount(shown)
  registry.mount(write)
  registry.set(write, undefined)
  await pause(40)
  expect(asked).toBe(2)
})

const name = Atom.keepAlive(Atom.make("nobody"))
const SetName = ({ to }: { readonly to: string }) => {
  use(RegistryContext).set(name, to)
  return null
}
const ShowName = () => useAtomValue(name)

it("without a registry of its own, the server shows one visitor what another one set", () => {
  renderToString(createElement(SetName, { to: "ada" }))
  expect(renderToString(createElement(ShowName))).toBe("ada")
  const own = createElement(RegistryContext, { value: AtomRegistry.make() }, createElement(ShowName))
  expect(renderToString(own)).toBe("nobody")
})
