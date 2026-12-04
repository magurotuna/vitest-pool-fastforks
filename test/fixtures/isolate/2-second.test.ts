import { appendFileSync } from "node:fs"
import { expect } from "vitest"
import { countFile, test } from "./fixtures.ts"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

const files = countFile()

// test/run.mjs sets ISOLATE=0 when it runs Vitest with --no-isolate.
test("a worker fixture", ({ setUpAt }) => {
  const shared = process.env.ISOLATE === "0"
  expect({ files, setUpAt }).toEqual({ files: shared ? 2 : 1, setUpAt: 1 })
})
