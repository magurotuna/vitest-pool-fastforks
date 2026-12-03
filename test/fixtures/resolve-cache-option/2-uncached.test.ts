// Project "uncached" (resolveCache: false). With a resolve cache, the child
// process would keep the result of this require() for 3-uncached-paths.test.ts.
import { expect, test } from "vitest"
import { importer } from "./fixture.ts"

test("require() without the resolve cache", () => {
  expect(importer.require("dep")).toBe("near")
})
