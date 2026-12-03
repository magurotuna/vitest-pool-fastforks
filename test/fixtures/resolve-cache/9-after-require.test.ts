// Runs after 5-hit.test.ts and 8-require.test.ts in the same child process.
import { expect, test } from "vitest"
import { importer } from "./fixture.ts"

test("require() in the next test file", () => {
  expect(importer.require("dep")).toBe("near")
})
