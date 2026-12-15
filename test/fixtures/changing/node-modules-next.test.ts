// Runs after node-modules-existing.test.ts in the same child process.
import { createRequire } from "node:module"
import { expect, test } from "vitest"

test("later test files do not get a stale cached file from node_modules", () => {
  const require = createRequire(import.meta.url)
  expect(require("./generated/node_modules/unchanged/index.cjs")).toBe("kept")
  expect(require("./generated/node_modules/existing/index.cjs")).toBe("new")
  expect(require("./generated/node_modules/existing-typeless/index.js")).toBe("new")
  expect(require("./generated/node_modules/moved/index.cjs")).toBe("new")
})
