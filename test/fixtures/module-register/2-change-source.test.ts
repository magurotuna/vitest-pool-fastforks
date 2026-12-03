import Module from "node:module"
import { load } from "native-import"
import { expect, test } from "vitest"

test("a module.register() load hook changes a module in node_modules", async () => {
  Module.register("./change-source-hooks.mjs", import.meta.url)
  expect((await load("changed")).default).toBe("changed")
  // 1-commonjs-format.test.ts loaded this module. A hit in the load cache would
  // skip the hook.
  expect((await load("cached")).default).toBe("changed")
})
