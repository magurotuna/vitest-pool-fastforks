import { appendFileSync } from "node:fs"
import { expect, test } from "vitest"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

const date = new Date("2026-01-01T00:00:00Z")

test("process.env.TZ changes the time zone of Date", () => {
  expect(date.getHours()).toBe(0)
  process.env.TZ = "Asia/Tokyo"
  expect(date.getHours()).toBe(9)
})

test("a file can change process.env and the umask", () => {
  process.env.FASTFORKS_FIXTURE = "changed"
  // Flip the write bit of the owner, which Windows also keeps.
  const umask = Number.parseInt(process.env.MAIN_UMASK ?? "", 8) ^ 0o200
  process.umask(umask)
  expect(process.umask(umask)).toBe(umask)
})
