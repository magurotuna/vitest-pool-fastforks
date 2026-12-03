// A test replaces Module._resolveFilename() or Module._findPath(), which
// require.resolve() calls, and then restores it. The later calls in this file
// and in 2-after-replace.test.ts must not get the result of the replacement.
import Module from "node:module"
import { expect, test } from "vitest"
import { importer, near, other } from "./fixture.ts"

test("require.resolve() with a replaced Module._resolveFilename()", () => {
  const original: unknown = Reflect.get(Module, "_resolveFilename")
  if (typeof original !== "function") throw new Error("Module._resolveFilename is not a function")
  Reflect.set(Module, "_resolveFilename", function (this: unknown, request: unknown, ...rest: unknown[]) {
    return request === "dep" ? other : Reflect.apply(original, this, [request, ...rest])
  })
  try {
    expect(importer.resolve("dep")).toBe(other)
  } finally {
    Reflect.set(Module, "_resolveFilename", original)
  }
  expect(importer.resolve("dep")).toBe(near)
})

test("require.resolve() with a replaced Module._findPath()", () => {
  const original: unknown = Reflect.get(Module, "_findPath")
  if (typeof original !== "function") throw new Error("Module._findPath is not a function")
  Reflect.set(Module, "_findPath", function (this: unknown, request: unknown, ...rest: unknown[]) {
    return request === "dep" ? other : Reflect.apply(original, this, [request, ...rest])
  })
  try {
    expect(importer.resolve("dep")).toBe(other)
  } finally {
    Reflect.set(Module, "_findPath", original)
  }
  expect(importer.resolve("dep")).toBe(near)
})
