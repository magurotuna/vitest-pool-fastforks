import { appendFileSync } from "node:fs"
import { expect } from "vitest"
import { countFile, test } from "./fixtures.ts"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

const files = countFile()

// The first file gets the same values with and without --no-isolate.
test("a worker fixture", ({ setUpAt }) => {
  expect({ files, setUpAt }).toEqual({ files: 1, setUpAt: 1 })
})
