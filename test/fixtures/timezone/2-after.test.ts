import { appendFileSync } from "node:fs"
import { expect, test } from "vitest"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

// 1-change.test.ts changed these. A new fork starts with the values of the
// main process, so this pool must put them back after each file.
test("the next file has the time zone of the main process", () => {
  expect(new Date("2026-01-01T00:00:00Z").getHours()).toBe(0)
  expect(process.env.TZ).toBe("UTC")
})

test("the next file has the process.env and the umask of the main process", () => {
  const umask = process.umask(0o022)
  process.umask(umask)
  expect(umask.toString(8)).toBe(process.env.MAIN_UMASK)
  expect(process.env.FASTFORKS_FIXTURE).toBeUndefined()
})
