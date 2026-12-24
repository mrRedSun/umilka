# Router loaders own what the server sent, Effect programs own what waits, and no data library is added

The router's loaders are the one owner of server data in the browser. A route's loader calls the server function, the page reads the answer from the loader, and a change that makes it old ends with `router.invalidate()` or with the server's answer laid over the loaded data. Work that waits, tries again or can be stopped is an Effect program outside React, which a component reads through `useSyncExternalStore`. Everything else is plain React state. Neither TanStack Query nor Effect's atoms are added.

We built the same part of the lesson page three times: loading with server rendering, saving drafts with retry, and progress that shows before the server has answered. Each version is a branch that runs, and each passes the same browser and end-to-end tests: `spike/state-query` (TanStack Query 5.108.9), `spike/state-atom` (`@effect/atom-react` 4.2.1) and `spike/state-plain` (this decision). They start from commit 882feda and are never merged.

## The numbers

| | Before | Query | Atoms | Loaders and Effect (chosen) |
| --- | --- | --- | --- | --- |
| Lesson route, raw bytes | 616,004 | 654,714 | 677,100 | 624,699 |
| Lesson route, gzip | 204,375 | 215,299 (+10,924) | 224,513 (+20,138) | 208,194 (+3,819) |
| Lesson route, Brotli | 177,257 | 186,767 (+9,510) | 194,720 (+17,463) | 180,695 (+3,438) |
| All browser code, gzip | 453,166 | 464,113 (+10,947) | 472,794 (+19,628) | 456,477 (+3,311) |
| Source lines added and removed, without tests | | +202 −110 | +350 −236 | +175 −151 |
| New packages in `apps/web/package.json` | | 2 | 2 | 0 |
| Draft tests: count, time inside the tests | 15, 33 to 85 ms | 15, 47 to 109 ms | 16, 51 to 124 ms | 16, 69 to 99 ms |
| Hydration asks for the lesson again | no | no | no, but only with `skipInitialRun` | no |
| Server HTML of an exercise: bytes, gzip | 37,884, 9,896 | 40,449, 10,912 | 38,425, 10,065 | 38,196, 9,950 |
| Lesson data sent with the page besides the text itself | once | once | once | once |
| Leaving before the lesson has loaded ends the call | no | yes | yes | yes |
| Stop, or leaving the page, ends the compile on the server | yes | yes | yes | yes |

Without the Effect version of draft saving, the chosen way costs 100 bytes of gzip on the lesson route and 14 lines. The other 3.7 kB are the parts of Effect that draft saving uses and that no page loaded before: `FiberHandle`, `Semaphore`, `Deferred` and `Schedule`. The Atom column has them too, so the atoms alone cost about 16 kB.

Anybody can repeat this on a checkout of a spike branch. Sizes come from clean builds. The draft tests' time is the range of five runs, so it shows that all are fast, not which is fastest.

```sh
pnpm install --frozen-lockfile
rm -rf apps/web/.output && pnpm build
node tools/measure-lesson.ts                  # sizes; for 882feda, pass its path to a spike's copy
git diff --numstat 882feda -- . ':!pnpm-lock.yaml' ':!tools'
pnpm exec vitest run apps/web/test            # unit tests: drafts, typed errors, limits of each library
pnpm check:browser
pnpm check:e2e                                # state.test.ts and leaving.test.ts hold the shared behaviour
```

## Why

- **The router already does the loading part.** It loads on the server, sends the data with the page, does not ask again at hydration, preloads on hover, and gives each loader a signal that ends the call when the learner leaves. Query and the atoms would each be a second cache behind it, and we would have to explain which of the two is right. In both spikes the loader stayed, because the redirect to sign-in, "not found" and the page title need it before anything renders.
- **Query cannot own a draft.** With its own `retry`, a save asked for during a pause waits until the pause ends, and nothing is tried again while the tab is in the background (`query-limits.test.ts` in the Query spike). A learner who types on, or presses Run, must not wait 30 seconds. So the Query spike keeps our own timer and uses Query only to send, which leaves two owners.
- **The atoms' write functions do the wrong thing for progress.** `Atom.fn` aborts a write when its component goes away, a second write aborts the first, and `Atom.optimistic` loads the whole source again after a success (`atom-limits.test.ts` in the Atom spike). The spike works because it goes around them. Every export of the atom modules in effect 4.2.1 is marked unstable, and the link to the router's server rendering is 15 lines that we would own.
- **Typed errors stay checked.** `call()` returns an envelope, and a `switch` over its error does not compile when a case is missing. An Effect says the same in its type. Query knows only the type that our helper states for a component, and code that awaits `fetchQuery` gets `unknown` (`typed-errors.test.ts` in the plain and the Query spike).

## Considered options

- **TanStack Query.** The best known of the three and the most stable: version 5 since 2023. It is the right tool when many components share data that goes stale by itself. This app has one reader for each piece of server data, and it changes when the learner does something. It would cost 11 kB on every lesson for a cache we would turn off (`staleTime: Infinity`).
- **Effect's atoms for React.** One model from the server to the component, and state that code outside React can read. It is the largest, the youngest and the most to learn: registry, families, idle time, serialization keys. We would take it up again when the modules are marked stable.
- **Today's classes, only tidied.** The smallest: 100 bytes. The loader and progress stay as in this option. We decided against it only for draft saving. The class kept a timer, a lock made of a promise and a failure counter by hand; the Effect version is as long, but says "one plan, one save at a time, these pauses" with parts that are tested elsewhere, and its tests move a clock instead of faking the browser's timers. This is a judgement about reading the code, not something the numbers prove.

## What goes where

| Code | Owner |
| --- | --- |
| Lesson, course, home, account, admin data | the route's loader, with the router's signal passed to `call()` |
| Progress in the lesson | the loaded page, the server's answers laid over it, and the steps that are on their way |
| Draft saving | moves to Effect: `makeWorkspace` in `lesson/workspace.ts` |
| Run, Check and Stop | is Effect already (`lesson/use-execution.ts`) and stays as it is |
| Loading Vim | stays plain: one import with a time limit, tried again only when the learner asks |
| The Vim setting between tabs | stays plain: a `BroadcastChannel` and saves in order. It moves if it ever has to try again |
| Forms | our own form holds the problems and the fields hold their text; sending is `call()`. TanStack Form was planned here. Why it is not used: [DESIGN.md](../DESIGN.md#account-settings-and-admin-pages) |
| Open dialogs, tabs, the palette's text, animation | React state and CSS |

The rule for new code: if it tries again by itself, has to wait its turn or can be stopped, it is an Effect program. If not, it is plain. The Vim setting's saves already wait their turn; that is one line today and no reason to move it.

### Loading

```tsx
loader: async ({ params, location, abortController: { signal } }) => {
  const result = await call(getCourse, GetCourse, { courseId: params.courseId }, { signal })
  if (result.ok) return result.value
  switch (result.error._tag) {
    case "NotFound":
      throw notFound()
    case "Unauthenticated":
      throw toSignIn(location)
    case "CallFailed":
      throw new Error("the course could not be loaded")
  }
}
```

### A change with retry

`ask` is `call` as an Effect. `ask` and the whole program are in `spike/state-plain`.

```ts
// It reads the files when its turn has come, so what waited is never old.
const saveOnce = Effect.suspend(() => save(snapshot().files)).pipe(
  Effect.uninterruptible,
  oneAtATime.withPermits(1),
)

// Running a new plan ends the pause or the wait of the one before, but never a save that is under way.
plan(
  saveOnce.pipe(
    Effect.retry({ schedule: everMoreSlowly, while: (problem) => !isRefusal(problem) }),
    Effect.delay(untilTypingStops),
  ),
)
```

### An optimistic change

Only where the server can say one thing. Continue on an explainer completes it. A quiz or an exercise is graded by the server, so its status waits for the answer.

```tsx
const [hoped, setHoped] = useState<ReadonlySet<StepId>>(new Set())

const record = async (stepId: StepId, evidence: unknown) => {
  setHoped((steps) => new Set(steps).add(stepId))
  const result = await call(recordEvidence, RecordEvidence, { courseId, stepId, evidence })
  // Only its own: another step may be on its way. A failure takes back what was shown, an answer replaces it.
  setHoped((steps) => new Set([...steps].filter((id) => id !== stepId)))
  if (result.ok) keepAnswer(stepId, result.value)
  return result
}

const statusOf = (slot: StepSlot) =>
  (hoped.has(slot.view.id) ? foreseen(slot.view) : null) ?? answers.get(slot.view.id)?.status ?? slot.status
```

## Consequences

- The slices of the overhaul (#14) add no state library. Course, home, account and admin pages follow "Loading"; admin actions keep `router.invalidate()`. The lesson slice takes draft saving and the optimistic step from `spike/state-plain`, with its tests.
- Something one page shows in two places, such as progress in the shell and in the lesson, is loaded by the route above both and passed down.
- Nothing of one learner reaches the next. Signing in and out load a new document (`account/enter.ts`), which empties the router, the desks and every program. On the server each request has a router of its own, and nothing is kept in a module. Both libraries need a client or registry for each request to be as safe: without one, atoms show one visitor what another set, which the Atom spike has a test for.
- Two tabs do not hear of each other's drafts or progress. None of the three does that by itself. The Vim setting keeps its channel.
- The content security policy stays as it is. The router's inline script carries the nonce in all three.
- A contributor needs to know the router's loaders, React, and five parts of Effect: `Effect.gen`, `retry` with a schedule, `FiberHandle`, `Semaphore` and `TestClock`.

## What would change our minds

- Two or more components that no common route loads for need the same server data, or data has to be refreshed while the learner only looks: a leaderboard, live progress of a group, lists loaded page by page. Then TanStack Query, and as the owner of all server data, with the loaders only filling it. Its spike shows how.
- The atom modules are marked stable, and at least three programs like draft saving share state with components.
- We write a cache by hand: a map of answers with ages. That is the sign that the first point has happened.
