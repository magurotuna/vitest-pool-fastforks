import { appendFileSync } from "node:fs"
import { load } from "native-import"
import { expect, test } from "vitest"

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
