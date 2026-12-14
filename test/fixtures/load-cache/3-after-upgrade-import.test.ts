import { load } from "native-import"
import { expect, test } from "vitest"
import { observeLoads, recordPid, usesFastForks } from "./observe.ts"

recordPid()

test("reuses upgraded typeless entries on import()", async () => {
  const hit = usesFastForks ? true : undefined
  const { loads } = await observeLoads(async () => {
    expect((await load("typeless/upgrade-cjs.js")).default).toEqual({ kind: "upgrade-cjs" })
    expect({ ...(await load("typeless/upgrade-esm.js")) }).toEqual({ kind: "upgrade-esm" })
  })
  expect(loads).toEqual([
    { url: "typeless/upgrade-cjs.js", format: "commonjs", shortCircuit: hit },
    { url: "typeless/upgrade-esm.js", format: "module", shortCircuit: hit },
  ])
})
