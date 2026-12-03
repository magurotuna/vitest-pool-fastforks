// The result of a require.resolve() also depends on its paths option and on
// module.paths of the parent. The resolve hook does not get them.
import { registerHooks } from "node:module"
import { join } from "node:path"
import { expect, test } from "vitest"
import { importer, near, other, otherDir } from "./fixture.ts"

test("require.resolve() with the paths option", () => {
  expect(importer.resolve("dep")).toBe(near)
  expect(importer.resolve("dep", { paths: [otherDir] })).toBe(other)
  expect(importer.resolve("dep")).toBe(near)
})

test("require.resolve() after a change of module.paths", () => {
  expect(importer.resolve("dep")).toBe(near)
  importer.paths.unshift(join(otherDir, "node_modules"))
  try {
    expect(importer.resolve("dep")).toBe(other)
  } finally {
    importer.paths.shift()
  }
  expect(importer.resolve("dep")).toBe(near)
})

test("require.resolve() with the paths option while a hook replaces the conditions", () => {
  // Without the condition 'require', the call must still skip the resolve cache.
  const hooks = registerHooks({
    resolve: (specifier, context, nextResolve) => nextResolve(specifier, { ...context, conditions: ["node", "default"] }),
  })
  try {
    expect(importer.resolve("dep")).toBe(near)
    expect(importer.resolve("dep", { paths: [otherDir] })).toBe(other)
  } finally {
    hooks.deregister()
  }
})

test("require.resolve() with the paths option after a require() that Node.js answers itself", () => {
  // The second require() returns from the cache of Node.js before the resolve
  // hook runs, so only the wrapper of Module._load() clears its mark.
  expect(importer.require("dep")).toBe("near")
  expect(importer.require("dep")).toBe("near")
  expect(importer.resolve("dep", { paths: [otherDir] })).toBe(other)
})
