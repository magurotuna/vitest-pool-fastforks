// Runs after 3-change.test.ts in the same child process.
import { expect, test } from "vitest"
import { condDefault, importer } from "./fixture.ts"

test("require.resolve() without the condition", () => {
  expect(importer.resolve("cond")).toBe(condDefault)
})

test("require.resolve() without the extension", () => {
  expect(() => importer.resolve("dep/thing")).toThrow(expect.objectContaining({ code: "MODULE_NOT_FOUND" }))
})
