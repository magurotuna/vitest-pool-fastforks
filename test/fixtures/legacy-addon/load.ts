import { appendFileSync } from "node:fs"
import { createRequire } from "node:module"
import { expect } from "vitest"

const require = createRequire(import.meta.url)
const ADDON = "./build/Release/legacy.node"
const HINT = "This child process loaded this native addon before"

// With the forks pool, each file loads the addon in a new process. With this
// pool, the files run in one child process (--maxWorkers=1), so only the first
// file can load it, and the error of a later file must contain the cause.
// test/run.mjs checks that the error happened.
export function loadAddon(): void {
  try {
    require(ADDON)
  } catch (error) {
    if (!(error instanceof Error)) throw error
    expect(error.message).toContain("Module did not self-register")
    expect(error.message).toContain(HINT)
    expect(error.stack).toContain(HINT)
    appendFileSync(new URL(`./hints-${process.env.POOL}`, import.meta.url), "hint\n")
    return
  }
  // The same file loads the addon again. This fails with the forks pool too,
  // so the error has no hint.
  delete require.cache[require.resolve(ADDON)]
  expect(() => require(ADDON)).toThrow(/did not self-register: '[^']*'\.$/)
}
