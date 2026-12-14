import type { TestProject } from "vitest/node"

export default function setup(project: TestProject) {
  project.provide("buf" as never, Buffer.from("cafebabe", "hex") as never)
  project.provide(
    "nested" as never,
    {
      buf: Buffer.from("01020304", "hex"),
      bytes: new Uint8Array([9, 8, 7]),
      view: new DataView(new Uint8Array([0x12, 0x34]).buffer),
    } as never,
  )
  process.env.FASTFORKS_IPC_ENV_CHECK = "from-main"
  project.provide("env" as never, process.env as never)
  return () => {
    const expected: Record<string, string> = {
      "sends Buffer values to the main process": "deadbeef",
      "keeps Buffer IPC working after a test replaces node:v8 methods": "8badf00d",
    }
    const tests = project.vitest.state.getTestModules().flatMap((m) => [...m.children.allTests()])
    for (const [name, hex] of Object.entries(expected)) {
      const found = tests.find((t) => t.name === name)
      if (!found) throw new Error(`missing test: ${name}`)
      const meta = found.meta() as { buf?: unknown; bytes?: unknown; env?: Record<string, unknown> }
      if (!Buffer.isBuffer(meta.buf)) {
        throw new Error(`${name}: expected meta.buf to be a Buffer, got ${meta.buf?.constructor?.name}`)
      }
      if (!(meta.buf.buffer instanceof ArrayBuffer)) {
        throw new Error(`${name}: expected meta.buf.buffer to be an ArrayBuffer`)
      }
      if (meta.buf.toString("hex") !== hex) {
        throw new Error(`${name}: expected meta.buf hex ${hex}, got ${meta.buf.toString("hex")}`)
      }
      if (!(meta.bytes instanceof Uint8Array) || Buffer.isBuffer(meta.bytes)) {
        throw new Error(`${name}: expected meta.bytes to remain a plain Uint8Array`)
      }
      if (name === "sends Buffer values to the main process" && meta.env?.FASTFORKS_IPC_WORKER_ENV !== "from-worker") {
        throw new Error(`${name}: expected meta.env to carry process.env properties`)
      }
    }
  }
}
