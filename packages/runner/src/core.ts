/**
 * The worker core: runs one fresh instance of a program and streams what it prints. The browser
 * worker (worker.ts) and the Node worker (node-worker.ts) are only message plumbing around it, so
 * authors' solutions are graded by the code learners run.
 *
 * No network, no DOM, no files: argv, an empty environment, the stdin given up front, clocks and
 * randomness.
 */
import { ConsoleStdout, File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim"

export interface WorkerRequest {
  /** Echoed in every reply. */
  readonly seq: number
  readonly id: string
  readonly bytes: ArrayBuffer
  readonly argv: ReadonlyArray<string>
  readonly stdin: string
  readonly outputBytes: number
}

export type OutputStream = "stdout" | "stderr"

/** The parent appends Output texts per stream; Finished adds nothing it has not already seen. */
export type WorkerReply = { readonly seq: number } & (
  | { readonly _tag: "Started" }
  | { readonly _tag: "Output"; readonly stream: OutputStream; readonly text: string }
  | { readonly _tag: "Finished"; readonly end: WorkerEnd; readonly ms: number }
  /** The program never started: the bytes are not a module this engine can run. */
  | { readonly _tag: "Unusable"; readonly error: string }
)

export type WorkerEnd =
  /** `proc_exit` code, or 0 when `_start` returned. */
  | { readonly _tag: "Exited"; readonly code: number }
  /** Any trap, including a Rust panic under panic=abort. `error` is the engine's text. */
  | { readonly _tag: "Trapped"; readonly error: string }
  | { readonly _tag: "OutputLimit"; readonly stream: OutputStream }

/**
 * When a stream may post. Everything still held in the worker is lost when the parent terminates
 * it, and the program holds the thread, so a post can only happen inside a write: there is no
 * timer to send the rest later. So writes post at once while the stream has credit. Each post
 * costs one, and one comes back every 50 ms. A program that prints a few lines and then loops
 * silently shows all of them, also after a long quiet calculation, and a flood settles at 20 posts
 * a second. Posting every write of a flood blocked the page for up to 242 ms in the proof.
 */
export const postingRate = { burst: 32, refillMs: 50 } as const

/** True when the write that is happening now may be posted. */
export const makePostingBudget = (now: () => number): (() => boolean) => {
  let credit: number = postingRate.burst
  let countedAt = now()
  return () => {
    const elapsed = now() - countedAt
    const earned = Math.floor(elapsed / postingRate.refillMs)
    if (earned > 0) {
      credit = Math.min(postingRate.burst, credit + earned)
      countedAt += earned * postingRate.refillMs
    }
    if (credit === 0) return false
    credit -= 1
    return true
  }
}

/** Thrown out of a write, through the program, to stop it there. */
class OutputLimitReached extends Error {
  readonly stream: OutputStream
  constructor(stream: OutputStream) {
    super("output limit")
    this.stream = stream
  }
}

const makeStream = (stream: OutputStream, maxBytes: number, post: (text: string) => void) => {
  const mayPost = makePostingBudget(() => performance.now())
  // Streaming, so a character split over two writes survives. A byte order mark is output too.
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true })
  let bytes = 0
  let held = ""
  let full = false
  const flush = () => {
    if (held !== "") post(held)
    held = ""
  }
  return {
    file: new ConsoleStdout((data) => {
      const kept = data.subarray(0, maxBytes - bytes)
      bytes += kept.length
      held += decoder.decode(kept, { stream: true })
      if (kept.length < data.length) {
        full = true
        flush()
        throw new OutputLimitReached(stream)
      }
      if (mayPost()) flush()
    }),
    end: () => {
      // A character the limit cut in half is dropped, not shown as a broken one.
      if (!full) held += decoder.decode()
      flush()
    },
  }
}

/** Exports of a WASI command. Anything else is refused before it runs. */
const isCommand = (
  instance: WebAssembly.Instance,
): instance is WebAssembly.Instance & {
  readonly exports: { readonly memory: WebAssembly.Memory; readonly _start: () => unknown }
} => instance.exports.memory instanceof WebAssembly.Memory && typeof instance.exports._start === "function"

/** A Check run alternates between two artifacts. A page can Run many, so older ones are dropped. */
const cachedModules = 2

/** One per worker. Compiles each artifact once while it stays among the last few used. */
export const makeWorkerCore = (post: (reply: WorkerReply) => void): ((request: WorkerRequest) => Promise<void>) => {
  const modules = new Map<string, WebAssembly.Module>()
  const moduleFor = async (id: string, bytes: ArrayBuffer): Promise<WebAssembly.Module> => {
    const module = modules.get(id) ?? (await WebAssembly.compile(bytes))
    modules.delete(id)
    modules.set(id, module)
    for (const oldest of modules.keys()) {
      if (modules.size <= cachedModules) break
      modules.delete(oldest)
    }
    return module
  }

  return async ({ seq, id, bytes, argv, stdin, outputBytes }) => {
    const streamTo = (stream: OutputStream) =>
      makeStream(stream, outputBytes, (text) => post({ seq, _tag: "Output", stream, text }))
    const stdout = streamTo("stdout")
    const stderr = streamTo("stderr")
    const input = new OpenFile(new File(new TextEncoder().encode(stdin), { readonly: true }))
    // The shim logs to the console when `debug` is left out.
    const wasi = new WASI([...argv], [], [input, stdout.file, stderr.file], { debug: false })

    let instance: WebAssembly.Instance
    try {
      instance = await WebAssembly.instantiate(await moduleFor(id, bytes), { wasi_snapshot_preview1: wasi.wasiImport })
      if (!isCommand(instance)) throw new Error("the module is not a WASI command")
    } catch (error) {
      post({ seq, _tag: "Unusable", error: String(error) })
      return
    }

    post({ seq, _tag: "Started" })
    const started = performance.now()
    const end = ((): WorkerEnd => {
      try {
        return { _tag: "Exited", code: wasi.start(instance) }
      } catch (error) {
        return error instanceof OutputLimitReached
          ? { _tag: "OutputLimit", stream: error.stream }
          : { _tag: "Trapped", error: String(error) }
      }
    })()
    const ms = performance.now() - started
    stdout.end()
    stderr.end()
    post({ seq, _tag: "Finished", end, ms })
  }
}
