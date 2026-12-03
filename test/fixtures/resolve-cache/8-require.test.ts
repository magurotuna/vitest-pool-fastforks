// A test replaces Module._resolveFilename(), which require() calls, and then
// restores it. A require() in 9-after-require.test.ts must not get the result
// of the replacement. (In this file, Node.js keeps the result itself.)
import Module from "node:module"
import { expect, test } from "vitest"
import { importer, other } from "./fixture.ts"

test("require() with a replaced Module._resolveFilename()", () => {
  const original: unknown = Reflect.get(Module, "_resolveFilename")
  if (typeof original !== "function") throw new Error("Module._resolveFilename is not a function")
  Reflect.set(Module, "_resolveFilename", function (this: unknown, request: unknown, ...rest: unknown[]) {
    return request === "dep" ? other : Reflect.apply(original, this, [request, ...rest])
  })
  try {
    expect(importer.require("dep")).toBe("other")
  } finally {
    Reflect.set(Module, "_resolveFilename", original)
  }
})
