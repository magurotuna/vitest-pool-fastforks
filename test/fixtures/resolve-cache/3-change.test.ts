// A test adds a condition or an extension. 4-after-change.test.ts runs next in
// the same child process, without them, and must not get these results.
import Module, { registerHooks } from "node:module"
import { expect, test } from "vitest"
import { condCustom, importer, thing } from "./fixture.ts"

test("require.resolve() with a condition that a hook adds", () => {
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

test("require.resolve() with an extension that a test adds", () => {
  const extensions: unknown = Reflect.get(Module, "_extensions")
  if (typeof extensions !== "object" || extensions === null) throw new Error("Module._extensions is not an object")
  Reflect.set(extensions, ".coffee", Reflect.get(extensions, ".js"))
  try {
    expect(importer.resolve("dep/thing")).toBe(thing)
  } finally {
    Reflect.deleteProperty(extensions, ".coffee")
  }
})
