import { appendFileSync } from "node:fs"
import { expect, inject, test } from "vitest"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("fetch() keeps the connection open", async () => {
  const response = await fetch(`http://127.0.0.1:${inject("port")}/`)
  expect(await response.text()).toBe("ok")
  expect(response.headers.get("connection")).toBe("keep-alive")
})
