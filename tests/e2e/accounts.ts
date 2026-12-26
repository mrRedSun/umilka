/** Accounts for the end-to-end tests: the owner's command, accounts written straight into the database, codes. */
import { execFile } from "node:child_process"
import { argon2Sync, createHash, createHmac, randomBytes } from "node:crypto"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { promisify } from "node:util"
import type { Page } from "playwright"
import { live, type TestApp } from "./app.ts"

const script = join(import.meta.dirname, "../../apps/web/scripts/accounts.ts")

/** `pnpm accounts ...` while the app runs. */
export const command = async (app: TestApp, ...args: ReadonlyArray<string>): Promise<string> => {
  const env = { PATH: process.env.PATH, DATA_DIR: app.dataDir, PUBLIC_ORIGIN: app.server().origin }
  return (await promisify(execFile)(process.execPath, [script, ...args], { env })).stdout
}
export const linkFrom = async (app: TestApp, ...args: ReadonlyArray<string>): Promise<string> => {
  const url = /http\S+/.exec(await command(app, ...args))?.[0]
  if (url === undefined) throw new Error("no link was printed")
  return url
}

export const password = "correct horse battery"
const phc = (() => {
  const salt = randomBytes(16)
  const costs = { memory: 64 * 1024, passes: 3, parallelism: 1 }
  const hash = argon2Sync("argon2id", { message: password, nonce: salt, tagLength: 32, ...costs })
  const text = (bytes: Buffer) => bytes.toString("base64").replaceAll("=", "")
  return `$argon2id$v=19$m=${costs.memory},t=${costs.passes},p=${costs.parallelism}$${text(salt)}$${text(hash)}`
})()

export const withDatabase = <A>(app: TestApp, run: (database: DatabaseSync) => A): A => {
  const database = new DatabaseSync(join(app.dataDir, "app.sqlite"), { timeout: 5_000 })
  try {
    return run(database)
  } finally {
    database.close()
  }
}

let made = 0
/** An account and a session of it. Returns the session's token. */
export const seed = (
  app: TestApp,
  username: string,
  more: {
    readonly role?: "admin" | "user"
    readonly expiresIn?: number
    readonly disabled?: boolean
    /** How the session began. */
    readonly method?: "password" | "oidc"
  } = {},
): string => {
  const token = randomBytes(32).toString("base64url")
  const id = `01ARZ3NDEKTSV4RRFFQ69G${String(++made).padStart(4, "0")}`
  const now = Date.now()
  withDatabase(app, (database) => {
    database
      .prepare(
        "INSERT INTO users (id, username, display_name, password_hash, role, disabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, username, `${username} the learner`, phc, more.role ?? "user", more.disabled ? 1 : 0, now)
    database
      .prepare("INSERT INTO sessions (token_hash, user_id, method, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run(
        createHash("sha256").update(token).digest(),
        id,
        more.method ?? "password",
        now,
        now + (more.expiresIn ?? 3_600_000),
      )
  })
  return token
}

export const sessionCookie = "__Host-umilka_session"

/** Gives a browser a session that is already in the database. */
export const carry = (page: Page, token: string) =>
  page.context().addCookies([
    {
      ...{ name: sessionCookie, value: token, domain: "localhost", path: "/" },
      ...{ secure: true, httpOnly: true, sameSite: "Lax" },
    },
  ])

export const cookieOf = async (page: Page) =>
  (await page.context().cookies()).find(({ name }) => name === sessionCookie)

/** What an authenticator app shows: written again here, so the app's own arithmetic is not its own judge. */
export const authenticator = (key: string, steps = 0): string => {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
  const bits = [...key.replaceAll(/\s/g, "")].map((c) => letters.indexOf(c).toString(2).padStart(5, "0")).join("")
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + steps))
  const mac = createHmac("sha1", secret).update(counter).digest()
  const at = (mac[19] ?? 0) & 15
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0")
}

export const setupLink = (app: TestApp): string => {
  // The last one: every start makes a new link.
  const found = app.logs.flatMap((line) => /"setupUrl":"([^"]+)"/.exec(line)?.[1] ?? []).at(-1)
  if (found === undefined) throw new Error("no setup link was logged")
  return found
}

/** The path of a link, for `visit`. */
export const local = (link: string): string => {
  const { pathname, hash } = new URL(link)
  return `${pathname}${hash}`
}
/** Waits for the page with this heading. A link or a form may load it as a new document, which comes alive later. */
export const heading = async (page: Page, name: string): Promise<void> => {
  await page.getByRole("heading", { name, exact: true }).waitFor()
  await live(page)
}

/** Says yes to the question that is open, which has to be this one. */
export const confirm = async (page: Page, question: string, answer: string): Promise<void> => {
  const dialog = page.getByRole("alertdialog", { name: question, exact: true })
  await dialog.getByRole("button", { name: answer, exact: true }).click()
  await dialog.waitFor({ state: "detached" })
}

/** The account forms, as a person finds them. */
export const forms = (page: Page) => {
  const field = (label: string) => page.getByRole("textbox", { name: label, exact: true })
  const press = (name: string) => page.getByRole("button", { name, exact: true }).click()
  return {
    field,
    press,
    signIn: async (username: string, word = password) => {
      await field("Username").fill(username)
      await page.getByLabel("Password", { exact: true }).fill(word)
      await press("Sign in")
    },
    newAccount: async (name: string, username: string, word = password) => {
      await field("Your name").fill(name)
      await field("Username").fill(username)
      await page.getByLabel("Password", { exact: true }).fill(word)
      await press("Create account")
    },
  }
}
