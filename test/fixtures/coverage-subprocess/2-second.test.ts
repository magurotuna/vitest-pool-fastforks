import { appendFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("coverage includes a child process", () => {
  const child = fileURLToPath(new URL("./src/child.mjs", import.meta.url))
  expect(execFileSync(process.execPath, [child, "second"], { encoding: "utf8" })).toBe("second\n")
})
