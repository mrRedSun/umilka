/** worker_threads entry: the same core as the browser's worker. */
import { parentPort } from "node:worker_threads"
import { makeWorkerCore, type WorkerRequest } from "./core.ts"

const run = makeWorkerCore((reply) => parentPort?.postMessage(reply))
parentPort?.on("message", (request: WorkerRequest) => run(request))
