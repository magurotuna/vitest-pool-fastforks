import { appendFileSync } from "node:fs"
import { createRequire } from "node:module"
import { load } from "native-import"
import { expect, test } from "vitest"
import { observeLoads } from "./observe.ts"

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

test("loads typeless CommonJS, syntax-detected ES modules, and JSON with require()", async () => {
  const { loads } = await observeLoads(() => {
    expect(requireFromHere("typeless")).toEqual({ kind: "typeless-cjs", dep: "typeless-dep" })
    expect({ ...requireFromHere("typeless/esm.js") }).toEqual({ kind: "typeless-esm" })
    expect(requireFromHere("typeless/upgrade-cjs.js")).toEqual({ kind: "upgrade-cjs" })
    expect({ ...requireFromHere("typeless/upgrade-esm.js") }).toEqual({ kind: "upgrade-esm" })
    expect(requireFromHere("typeless/custom-resolve.js")).toEqual({ kind: "custom-resolve" })
    expect(requireFromHere("typeless/data.json")).toEqual({ kind: "json" })
  })
  expect(loads).toEqual([
    { url: "typeless/cjs.js", format: undefined, shortCircuit: undefined },
    { url: "typeless/dep.js", format: undefined, shortCircuit: undefined },
    { url: "typeless/esm.js", format: undefined, shortCircuit: undefined },
    { url: "typeless/upgrade-cjs.js", format: undefined, shortCircuit: undefined },
    { url: "typeless/upgrade-esm.js", format: undefined, shortCircuit: undefined },
    { url: "typeless/custom-resolve.js", format: undefined, shortCircuit: undefined },
    { url: "typeless/data.json", format: "json", shortCircuit: undefined },
  ])
})
