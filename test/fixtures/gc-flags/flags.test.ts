import inspector from "node:inspector"
import { Session } from "node:inspector/promises"
import { expect, test } from "vitest"

// The child process started, and the test file sees the same gc and execArgv
// as with forks.
test("flags behave the same as with forks", async () => {
  expect(typeof (globalThis as any).gc).toBe("undefined")
  expect(process.execArgv).not.toContain("--no-compilation-cache")
  const exposedAs = process.env.EXPOSED_AS
  if (exposedAs) expect(typeof (globalThis as any)[exposedAs]).toBe("function")
  if (process.env.CHECK_INSPECTOR) {
    const session = new Session()
    session.connect()
    try {
      const { result } = await session.post("Runtime.evaluate", { expression: "40 + 2" })
      expect(result.value).toBe(42)
    } finally {
      session.disconnect()
    }
  }
  if (process.env.CHECK_DEBUGGER) {
    expect(inspector.url()).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\//)
  }
})
