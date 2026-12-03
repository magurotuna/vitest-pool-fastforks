// The CommonJS loader strips the types of the file, finds the export
// statement, and loads the file as an ES module. As tsImport() of tsx, add a
// query, so that the URL differs from the URL of that ES module.
import Module from "node:module"
import { load } from "native-import"
import { expect, test } from "vitest"

test("imports a .ts file that a module.register() hook gives the format commonjs", async () => {
  // Fill the load cache with this module before the hooks of the pool go away.
  // 2-change-source.test.ts loads it again.
  expect((await load("cached")).default).toBe("original")
  Module.register("./commonjs-format-hooks.mjs", import.meta.url)
  const ns = await load(new URL("./no-type/value.ts?namespace", import.meta.url).href)
  expect(ns.value ?? ns.default?.value).toBe(1)
})
