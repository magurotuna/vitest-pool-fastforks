// Runs after 6-write.test.ts in the same child process.
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, expect, test } from "vitest"
import { generated, importer, lookupPaths, near, written } from "./fixture.ts"

afterAll(() => {
  rmSync(written, { recursive: true, force: true })
  rmSync(generated, { recursive: true, force: true })
})

test("require.resolve() of a package that a test changed", () => {
  writeFileSync(join(written, "package.json"), '{ "main": "b.js" }\n')
  writeFileSync(join(written, "b.js"), 'module.exports = "b"\n')
  rmSync(join(written, "a.js"))
  expect(importer.resolve(written)).toBe(join(written, "b.js"))
})

test("require.resolve() with a new file in a lookup path outside node_modules", () => {
  mkdirSync(generated, { recursive: true })
  writeFileSync(join(generated, "item.js"), 'module.exports = "generated"\n')
  expect(importer.resolve("./item", { paths: lookupPaths })).toBe(join(generated, "item.js"))
})

test("require.resolve() after a test restored fs.realpathSync", () => {
  expect(importer.resolve("dep")).toBe(near)
})
