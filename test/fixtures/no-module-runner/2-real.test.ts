import { appendFileSync } from "node:fs"
import { basename } from "pathe"
import { expect, test } from "vitest"
import { value } from "./dep.ts"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

// 1-mock.test.ts mocked these modules. This file must get the real ones.
test("the next file gets the real modules", () => {
  expect(value).toBe("real")
  expect(basename("/a/b.txt")).toBe("b.txt")
})
