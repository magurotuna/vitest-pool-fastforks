import { appendFileSync } from "node:fs"
import v8 from "node:v8"
import { expect, inject, test } from "vitest"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("keeps Buffer IPC working after a test replaces node:v8 methods", async ({ task }) => {
  const buf = inject("buf" as never) as Buffer
  expect(Buffer.isBuffer(buf)).toBe(true)
  expect(buf.toString("hex")).toBe("cafebabe")

  const fail = (): never => {
    throw new Error("the test replaced this node:v8 method")
  }
  Reflect.set(v8, "serialize", fail)
  Reflect.set(v8, "deserialize", fail)

  const mod = await import("./dep-2.ts")
  expect(mod.dep2).toBe("dep-2")

  const meta = task.meta as Record<string, unknown>
  meta.buf = Buffer.from("8badf00d", "hex")
  meta.bytes = new Uint8Array([7, 8, 9])
})
