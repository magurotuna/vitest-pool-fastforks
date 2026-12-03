// Runs after 1-replace.test.ts to 4-after-change.test.ts, in the same child
// process. The first test is the first require() of "dep" from the importer,
// so the resolve hook of the pool runs while the test replaces built-in
// methods. 9-after-require.test.ts gets its result from the shared cache.
import { registerHooks } from "node:module"
import { expect, test } from "vitest"
import { condCustom, condDefault, importer } from "./fixture.ts"

test("require() while a test replaces built-in methods", () => {
  const { includes, endsWith } = String.prototype
  const { join } = Array.prototype
  const { isArray } = Array
  const { keys } = Object
  const { forEach, has, add } = Set.prototype
  const { get, set } = Reflect
  const replacement = (): never => {
    throw new Error("the test replaced this method")
  }
  let resolved: unknown
  try {
    String.prototype.includes = replacement
    String.prototype.endsWith = replacement
    Array.prototype.join = replacement
    Array.isArray = replacement
    Object.keys = replacement
    Set.prototype.forEach = replacement
    Set.prototype.has = replacement
    Set.prototype.add = replacement
    Reflect.get = replacement
    Reflect.set = replacement
    resolved = importer.require("dep")
  } finally {
    String.prototype.includes = includes
    String.prototype.endsWith = endsWith
    Array.prototype.join = join
    Array.isArray = isArray
    Object.keys = keys
    Set.prototype.forEach = forEach
    Set.prototype.has = has
    Set.prototype.add = add
    Reflect.get = get
    Reflect.set = set
  }
  expect(resolved).toBe("near")
})

test("require.resolve() of an export with another condition after an earlier call", () => {
  expect(importer.resolve("cond")).toBe(condDefault)
  const hooks = registerHooks({
    resolve: (specifier, context, nextResolve) =>
      nextResolve(specifier, { ...context, conditions: [...context.conditions, "custom"] }),
  })
  try {
    expect(importer.resolve("cond")).toBe(condCustom)
  } finally {
    hooks.deregister()
  }
})
