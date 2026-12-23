/** Server functions of the admin page, one per contract, as in functions.ts. */
import { createServerFn } from "@tanstack/react-start"
import { Effect, Redacted } from "effect"
import { CreateInvite, CreateReset, GetAccounts, SetDisabled } from "./contracts.ts"
import { decodeInput, serveAdmin } from "./rpc.server.ts"

const shown = (url: Redacted.Redacted<URL>) => ({ url: Redacted.make(Redacted.value(url).href) })

export const getAccounts = createServerFn({ method: "POST" })
  .validator(decodeInput(GetAccounts))
  .handler(serveAdmin(GetAccounts, (_input, auth, { administration }) => administration.accounts(auth)))

export const createInvite = createServerFn({ method: "POST" })
  .validator(decodeInput(CreateInvite))
  .handler(
    serveAdmin(CreateInvite, ({ role }, auth, { administration, client }) =>
      Effect.map(administration.createInvite(auth, role, client), shown),
    ),
  )

export const createReset = createServerFn({ method: "POST" })
  .validator(decodeInput(CreateReset))
  .handler(
    serveAdmin(CreateReset, ({ userId }, auth, { administration, client }) =>
      Effect.map(administration.createReset(auth, userId, client), shown),
    ),
  )

export const setDisabled = createServerFn({ method: "POST" })
  .validator(decodeInput(SetDisabled))
  .handler(
    serveAdmin(SetDisabled, ({ userId, disabled }, auth, { administration, client }) =>
      Effect.as(administration.setDisabled(auth, userId, disabled, client), null),
    ),
  )
