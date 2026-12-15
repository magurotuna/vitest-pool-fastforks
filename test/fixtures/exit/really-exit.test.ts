import { writeSync } from "node:fs"
import { test } from "vitest"

test("reallyExit", () => {
  writeSync(2, "REALLY-EXIT-STDERR\n")
  ;(process as any).reallyExit(5)
})
