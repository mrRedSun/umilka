/** worker_threads entry: the same core as the browser's worker. */
import { parentPort } from "node:worker_threads"
import { makeWorkerCore, type WorkerRequest } from "./core.ts"

const run = makeWorkerCore((reply) => parentPort?.postMessage(reply))
// A failure in here ends this thread, and the executor hears of it as the worker's "error".
parentPort?.on("message", (request: WorkerRequest) => void run(request))
