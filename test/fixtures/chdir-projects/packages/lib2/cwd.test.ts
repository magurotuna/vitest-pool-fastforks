import { realpathSync } from "node:fs"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

test("setupFiles changes the working directory to the project", () => {
  expect(realpathSync.native(process.cwd())).toBe(realpathSync.native(dirname(fileURLToPath(import.meta.url))))
})
