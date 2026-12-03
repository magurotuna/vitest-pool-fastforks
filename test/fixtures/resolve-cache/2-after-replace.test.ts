// Runs after 1-replace.test.ts in the same child process.
import { expect, test } from "vitest"
import { importer, near } from "./fixture.ts"

test("require.resolve() in the next test file", () => {
  expect(importer.resolve("dep")).toBe(near)
})
