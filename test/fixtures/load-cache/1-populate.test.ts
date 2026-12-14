import { appendFileSync } from "node:fs"
import { createRequire } from "node:module"
import { load } from "native-import"
import { expect, test } from "vitest"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

const requireFromHere = createRequire(import.meta.url)

test("populates the load and resolve caches from node_modules", async () => {
  expect(() => requireFromHere("bom-shebang")).toThrow(SyntaxError)
  expect((await load("bom-shebang")).value).toBe("ascii-bom-shebang")
  expect((await load("bom-shebang/unicode")).value).toBe("日本語-bom-shebang")
  expect((await load("bom-shebang/attributed", { with: { variant: "alt" } })).value).toBe("alt")
  expect((await load("preload-json-attr")).default).toEqual({ fromPreload: true })
  expect((await load("dual-format/a")).default).toBeUndefined()
  expect((await load("dual-format-b-as-cjs")).default).toEqual({ mode: "cjs" })
})
