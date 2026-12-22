/**
 * Browser worker entry. Bundled with the shim into one same-origin module, served with
 *   Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'
 */
import { makeWorkerCore, type WorkerRequest } from "./core.ts"

const run = makeWorkerCore((reply) => self.postMessage(reply))
self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => run(data)
