import { createRequire } from "node:module"
import { expect, test } from "vitest"

test("node_modules", () => {
  const require = createRequire(import.meta.url)
  expect(require("./node_modules/unchanged/index.cjs")).toBe("unchanged")
  expect(require("./node_modules/watched/index.cjs")).toBe(1)
})
