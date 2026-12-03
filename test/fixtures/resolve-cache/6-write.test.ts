// Writes files that 7-after-write.test.ts changes. The shared cache must not
// keep results that these files can change. test/run.mjs runs the pools one
// after another, so two runs do not write these paths at the same time.
import fs, { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"
import { generated, importer, lookupPaths, near, other, otherItem, written } from "./fixture.ts"

test("require.resolve() of a package that a test wrote", () => {
  rmSync(written, { recursive: true, force: true })
  mkdirSync(written, { recursive: true })
  writeFileSync(join(written, "package.json"), '{ "main": "a.js" }\n')
  writeFileSync(join(written, "a.js"), 'module.exports = "a"\n')
  expect(importer.resolve(written)).toBe(join(written, "a.js"))
})

test("require.resolve() with a lookup path outside node_modules", () => {
  rmSync(generated, { recursive: true, force: true })
  expect(importer.resolve("./item", { paths: lookupPaths })).toBe(otherItem)
})

test("require.resolve() while a test replaces fs.realpathSync", () => {
  // Node.js calls fs.realpathSync of the fs module, so that a test can mock it.
  const original = fs.realpathSync
  Reflect.set(fs, "realpathSync", (path: unknown, ...rest: unknown[]) =>
    path === near ? other : Reflect.apply(original, fs, [path, ...rest]),
  )
  try {
    expect(importer.resolve("dep")).toBe(other)
  } finally {
    Reflect.set(fs, "realpathSync", original)
  }
})
