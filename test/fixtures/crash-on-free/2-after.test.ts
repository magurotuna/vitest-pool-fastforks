import { appendFileSync } from "node:fs"
import { expect, test } from "vitest"

appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("runs in a new child process after the earlier free exited", () => {
  expect(2).toBe(2)
})
