import { appendFileSync } from "node:fs"
import { expect, test } from "vitest"

appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("runs in the snapshot project", () => {
  expect(1 + 1).toBe(2)
})
