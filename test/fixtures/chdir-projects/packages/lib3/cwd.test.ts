import { realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

// This project has no setupFiles, so its files start where Vitest started.
test("the working directory is where Vitest started", () => {
  const fixture = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
  expect(realpathSync.native(process.cwd())).toBe(realpathSync.native(fixture))
})
