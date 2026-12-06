import { appendFileSync } from "node:fs"
import { basename } from "pathe"
import { expect, test, vi } from "vitest"
import { value } from "./dep.ts"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

vi.mock("./dep.ts", () => ({ value: "mocked" }))
vi.mock("pathe", () => ({ basename: () => "mocked" }))

// The module runner provides import.meta.env.
test("the file runs without the module runner", () => {
  expect("env" in import.meta).toBe(false)
})

test("vi.mock replaces a local module", () => {
  expect(value).toBe("mocked")
})

test("vi.mock replaces a module in node_modules", () => {
  expect(basename("/a/b.txt")).toBe("mocked")
})
