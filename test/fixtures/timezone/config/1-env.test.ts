import { appendFileSync } from "node:fs"
import { expect, test } from "vitest"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`../pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("TZ from the env option changes the time zone of Date", () => {
  expect(process.env.TZ).toBe("America/New_York")
  expect(new Date("2026-01-01T00:00:00Z").getHours()).toBe(19)
  // 2-env.test.ts checks that the next file gets the TZ of the env option back.
  process.env.TZ = "Asia/Tokyo"
})
