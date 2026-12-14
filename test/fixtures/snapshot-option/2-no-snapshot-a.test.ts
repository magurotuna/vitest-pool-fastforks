import { once } from "node:events"
import { appendFileSync } from "node:fs"
import { Worker } from "node:worker_threads"
import { expect, test } from "vitest"

appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("starts a worker thread with a 6 MiB old-generation limit", async () => {
  const worker = new Worker(
    "const { parentPort } = require('node:worker_threads'); parentPort.postMessage('ok')",
    { eval: true, resourceLimits: { maxOldGenerationSizeMb: 6 } },
  )
  const [[message], [code]] = await Promise.all([once(worker, "message"), once(worker, "exit")])
  expect(message).toBe("ok")
  expect(code).toBe(0)
})
