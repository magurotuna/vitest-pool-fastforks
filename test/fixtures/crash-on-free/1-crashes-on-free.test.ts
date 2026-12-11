import { appendFileSync, writeFileSync } from "node:fs"
import { expect, test } from "vitest"

appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("leaves a marker so that the host exits during free", () => {
  if (process.env.POOL === "fastforks") {
    writeFileSync(new URL("./.crash-on-free", import.meta.url), String(process.pid))
  }
  expect(1).toBe(1)
})
