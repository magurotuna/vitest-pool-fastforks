// Project "cached": the pool keeps the result of this require() in the resolve
// cache of the child process.
import { expect, test } from "vitest"
import { importer } from "./fixture.ts"

test("require() with the resolve cache", () => {
  expect(importer.require("dep")).toBe("near")
})
