/**
 * One contestant of accounts-races.test.ts: a thread with a database connection of its own, as the
 * app and the `accounts` command have. For each race it gets ready, waits for the others, and does
 * one thing.
 */

import { createHash } from "node:crypto"
import { parentPort, workerData } from "node:worker_threads"
import { AccountStore, type Accounts, type AccountsOwner, Administration, Auth, SingleSignOn } from "@workspace/app"
import { Digest, DisplayName, UserId, Username } from "@workspace/domain"
import { Effect, ManagedRuntime, Option } from "effect"
import { accounts, from, makeAccounts, outcome, own, owner, provider, secret } from "./accounts-support.ts"

export type Move =
  | { readonly do: "accept"; readonly purpose: "invite" | "setup"; readonly token: string; readonly username: string }
  | { readonly do: "reset"; readonly token: string; readonly password: string }
  | { readonly do: "sign in"; readonly username: string; readonly password: string; readonly totp: string | null }
  | { readonly do: "change password"; readonly session: string; readonly current: string; readonly next: string }
  | { readonly do: "confirm TOTP"; readonly session: string; readonly code: string }
  | { readonly do: "disable"; readonly username: string }
  | { readonly do: "disable as admin"; readonly session: string; readonly userId: string }
  | { readonly do: "demote as admin"; readonly session: string; readonly userId: string }
  | { readonly do: "link"; readonly session: string; readonly subject: string }
  | { readonly do: "unlink"; readonly session: string; readonly subject: string }

export interface Race {
  /** Counts who is ready. */
  readonly gate: Int32Array
  readonly racers: number
  readonly move: Move
}

const client = from("198.51.100.7")
const runtime = ManagedRuntime.make(makeAccounts({ filename: workerData }))

const run = (
  move: Move,
): Effect.Effect<string, never, Accounts | AccountsOwner | AccountStore | Administration | Auth | SingleSignOn> => {
  switch (move.do) {
    case "accept":
      return outcome(
        accounts((a) =>
          a.createAccount(
            {
              ...{ token: secret(move.token), purpose: move.purpose, password: secret("correct horse battery") },
              ...{ username: Username.make(move.username), displayName: DisplayName.make("Racer") },
            },
            client,
          ),
        ),
      )
    case "reset":
      return outcome(
        accounts((a) => a.resetPassword({ token: secret(move.token), password: secret(move.password) }, client)),
      )
    case "sign in":
      return outcome(
        accounts((a) =>
          a.signIn({ username: move.username, password: secret(move.password), totp: move.totp }, client),
        ),
      )
    case "change password":
      return outcome(
        Effect.gen(function* () {
          const token = secret(move.session)
          const auth = yield* own(token)
          const input = { current: secret(move.current), next: secret(move.next) }
          yield* accounts((a) => a.changePassword(auth, input, token, client))
        }),
      )
    case "confirm TOTP":
      return outcome(
        Effect.gen(function* () {
          const auth = yield* own(secret(move.session))
          yield* accounts((a) => a.confirmTotp(auth, move.code, client))
        }),
      )
    case "disable":
      return outcome(owner((o) => o.setDisabled(move.username, true)))
    case "disable as admin":
      return outcome(
        Effect.gen(function* () {
          const auth = yield* Auth.use((a) => a.authorize(Option.some(secret(move.session)), "admin"))
          yield* Administration.use((a) => a.setDisabled(auth, UserId.make(move.userId), true, client))
        }),
      )
    case "demote as admin":
      return outcome(
        Effect.gen(function* () {
          const auth = yield* Auth.use((a) => a.authorize(Option.some(secret(move.session)), "admin"))
          yield* Administration.use((a) => a.setRole(auth, UserId.make(move.userId), "user", client))
        }),
      )
    case "link":
      return outcome(
        Effect.gen(function* () {
          const { userId } = yield* own(secret(move.session))
          const session = Digest.make(createHash("sha256").update(move.session).digest("hex"))
          const identity = { provider, subject: move.subject }
          const result = yield* AccountStore.use((store) => store.linkIdentity(userId, session, identity))
          return result === "linked" ? undefined : yield* Effect.fail({ _tag: result })
        }),
      )
    case "unlink":
      return outcome(
        Effect.gen(function* () {
          const token = secret(move.session)
          const auth = yield* own(token)
          yield* SingleSignOn.use((s) => s.unlink(auth, { provider, subject: move.subject }, token, client))
        }),
      )
  }
}

const waitForAll = ({ gate, racers }: Race) =>
  Effect.sync(() => {
    Atomics.add(gate, 0, 1)
    Atomics.notify(gate, 0)
    for (let ready = Atomics.load(gate, 0); ready < racers; ready = Atomics.load(gate, 0)) {
      Atomics.wait(gate, 0, ready, 1_000)
    }
  })

// Everything is open before the first race starts.
await runtime.runPromise(Effect.void)
parentPort?.postMessage("ready")
const enter = async (race: Race) => {
  parentPort?.postMessage(await runtime.runPromise(Effect.andThen(waitForAll(race), run(race.move))))
}
// A failure ends this thread, and nobody listens for its "error", so the test run fails.
parentPort?.on("message", (race: Race) => void enter(race))
