import { appendFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { load } from "native-import"
import { expect, test } from "vitest"
import { observeLoads, packageFileUrl, requireFromHere, usesFastForks } from "./observe.ts"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("loads cached UTF-8 BOM + shebang ES modules from node_modules", async () => {
  expect((await load("bom-shebang")).value).toBe("ascii-bom-shebang")
  expect((await load("bom-shebang/unicode")).value).toBe("日本語-bom-shebang")
})

test("rejects importing a cached JS ES module with type: json attributes", async () => {
  await expect(load("bom-shebang", { with: { type: "json" } })).rejects.toMatchObject({
    code: "ERR_IMPORT_ATTRIBUTE_TYPE_INCOMPATIBLE",
  })

  const { keys } = Object
  const { ownKeys } = Reflect
  const replacement = (): never => {
    throw new Error("the test replaced this method")
  }
  let caught: unknown
  try {
    Object.keys = replacement
    Reflect.ownKeys = replacement
    try {
      await load("bom-shebang/unicode", { with: { type: "json" } })
    } catch (error) {
      caught = error
    }
  } finally {
    Object.keys = keys
    Reflect.ownKeys = ownKeys
  }
  expect(caught).toMatchObject({
    code: "ERR_IMPORT_ATTRIBUTE_TYPE_INCOMPATIBLE",
  })
})

test("keeps importAttributes from a preload resolve hook and respects explicit load formats", async () => {
  expect((await load("bom-shebang/attributed")).value).toBe("original")
  expect((await load("preload-json-attr")).default).toEqual({ fromPreload: true })
  expect((await load("dual-format-a-as-cjs")).default).toEqual({ mode: "cjs" })
  expect((await load("dual-format/b")).default).toBeUndefined()
})

test("reuses cached typeless CommonJS and syntax-detected ES modules on require()", async () => {
  const hit = usesFastForks ? true : undefined
  const { loads } = await observeLoads(() => {
    expect(requireFromHere("typeless")).toEqual({ kind: "typeless-cjs", dep: "typeless-dep" })
    expect({ ...requireFromHere("typeless/esm.js") }).toEqual({ kind: "typeless-esm" })
  })
  expect(loads).toEqual([
    { url: "typeless/cjs.js", format: undefined, shortCircuit: hit },
    { url: "typeless/dep.js", format: undefined, shortCircuit: hit },
    { url: "typeless/esm.js", format: undefined, shortCircuit: hit },
  ])
})

test("upgrades typeless entries when import() loads them after require()", async () => {
  const customUrl = packageFileUrl("typeless/custom-resolve.js")
  const resolveHook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "custom:typeless") return { url: customUrl, shortCircuit: true }
      return nextResolve(specifier, context)
    },
  })
  try {
    const { loads } = await observeLoads(async () => {
      expect((await load("typeless/upgrade-cjs.js")).default).toEqual({ kind: "upgrade-cjs" })
      expect({ ...(await load("typeless/upgrade-esm.js")) }).toEqual({ kind: "upgrade-esm" })
      expect((await load("custom:typeless")).default).toEqual({ kind: "custom-resolve" })
      expect(requireFromHere("typeless/data.json")).toEqual({ kind: "json" })
      expect((await load(packageFileUrl("typeless/data.json"), { with: { type: "json" } })).default).toEqual({
        kind: "json",
      })
    })
    expect(loads).toEqual([
      { url: "typeless/upgrade-cjs.js", format: "commonjs", shortCircuit: undefined },
      { url: "typeless/upgrade-esm.js", format: "module", shortCircuit: undefined },
      { url: "typeless/custom-resolve.js", format: "commonjs", shortCircuit: undefined },
      { url: "typeless/data.json", format: "json", shortCircuit: undefined },
      { url: "typeless/data.json", format: "json", shortCircuit: undefined },
    ])
  } finally {
    resolveHook.deregister()
  }
})
