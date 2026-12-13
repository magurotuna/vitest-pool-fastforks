import { appendFileSync } from "node:fs"
import { expect, inject, test } from "vitest"

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test("receives Buffer values from provide() via inject()", () => {
  const buf = inject("buf" as never) as Buffer
  expect(Buffer.isBuffer(buf)).toBe(true)
  expect(buf instanceof Buffer).toBe(true)
  expect(buf.buffer).toBeInstanceOf(ArrayBuffer)
  expect(Object.getPrototypeOf(buf.buffer)).toBe(ArrayBuffer.prototype)
  expect(buf.toString("hex")).toBe("cafebabe")

  const nested = inject("nested" as never) as { buf: Buffer; bytes: Uint8Array; view: DataView }
  expect(Buffer.isBuffer(nested.buf)).toBe(true)
  expect(nested.buf.buffer).toBeInstanceOf(ArrayBuffer)
  expect(nested.buf.toString("hex")).toBe("01020304")
  expect(Buffer.isBuffer(nested.bytes)).toBe(false)
  expect(nested.bytes instanceof Uint8Array).toBe(true)
  expect(nested.bytes.buffer).toBeInstanceOf(ArrayBuffer)
  expect([...nested.bytes]).toEqual([9, 8, 7])
  expect(nested.view).toBeInstanceOf(DataView)
  expect(nested.view.buffer).toBeInstanceOf(ArrayBuffer)
  expect(nested.view.getUint16(0)).toBe(0x1234)

  const env = inject("env" as never) as Record<string, string>
  expect(env.FASTFORKS_IPC_ENV_CHECK).toBe("from-main")
})

test("sends Buffer values to the main process", async ({ task }) => {
  const received: unknown[] = []
  const onMessage = (message: unknown) => {
    received.push(message)
  }
  process.on("message", onMessage)
  try {
    const mod = await import("./dep-1.ts")
    expect(mod.dep1).toBe("dep-1")
  } finally {
    process.off("message", onMessage)
  }
  expect(received.length).toBeGreaterThan(0)
  expect(received.every((m) => m instanceof Object)).toBe(true)

  const callbackError = await new Promise<Error | null>((resolve) => {
    const ok = process.send!({ custom: Buffer.from("feedface", "hex") }, (err) => resolve(err))
    expect(ok).toBe(true)
  })
  expect(callbackError).toBeNull()
  expect(() => process.send!({ uncloneable: () => {} })).toThrow(Error)
  expect(() => (process.send as (m?: unknown) => boolean)()).toThrow(TypeError)

  process.env.FASTFORKS_IPC_WORKER_ENV = "from-worker"
  const meta = task.meta as Record<string, unknown>
  meta.buf = Buffer.from("deadbeef", "hex")
  meta.bytes = new Uint8Array([4, 5, 6])
  meta.env = process.env
})
