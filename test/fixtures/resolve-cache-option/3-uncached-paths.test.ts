// Project "uncached" (resolveCache: false). Runs after 1-cached.test.ts and
// 2-uncached.test.ts. The resolve hook does not get module.paths, so only
// Node.js can resolve this require().
import { expect, test } from "vitest"
import { importer, otherModules } from "./fixture.ts"

test("require() after a change of module.paths", () => {
  importer.paths.unshift(otherModules)
  try {
    expect(importer.require("dep")).toBe("other")
  } finally {
    importer.paths.shift()
  }
})
