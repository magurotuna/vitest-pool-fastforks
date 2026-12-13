import { spawn } from 'node:child_process'
import { generateKeySync } from 'node:crypto'
import { once } from 'node:events'
import { describe, expect, test } from 'vite-plus/test'
import { serializeMessage } from '../../src/ipc.ts'
import { FastForksPoolWorker, Host, usesInspectorCoverage } from '../../src/pool.ts'

// A child process can close its channel before it exits: on Windows, the
// pipe breaks while the child process exits. A request must then reject, and
// must not become an 'error' event that nobody listens to.
test('a request to a child process that closed its channel rejects', async () => {
  const child = spawn(process.execPath, ['-e', 'process.disconnect(); setTimeout(() => {}, 10_000)'], {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  try {
    await once(child, 'disconnect')
    const host = new Host(child, 'key', {
      hosts: new Set(),
      idle: [],
      waiters: [],
      limit: 1,
      starting: 0,
      memoryLimit: 0,
      closed: false,
      inRun: false,
      run: 0,
    })
    await expect(host.request('free', 1, 'freed')).rejects.toMatchObject({ code: 'ERR_IPC_CHANNEL_CLOSED' })
  } finally {
    child.kill()
  }
})

// Vitest sends a cancel (for example with --bail) to every worker, also to one
// that still waits for a child process.
test('a message before the worker has a child process does not throw', () => {
  const worker = new FastForksPoolWorker({} as never, {} as never)
  expect(() => worker.send({} as never)).not.toThrow()
})

test('deserialize decodes serialized messages and keeps non-byte values as they are', () => {
  const worker = new FastForksPoolWorker({} as never, {} as never)
  const key = Object.assign(generateKeySync('hmac', { length: 128 }), { tag: 'hmac' })
  const decoded = worker.deserialize(
    serializeMessage({
      buf: Buffer.from('cafebabe', 'hex'),
      bytes: new Uint8Array([1, 2, 3]),
      env: process.env,
      key,
    }),
  ) as { buf: Buffer; bytes: Uint8Array; env: Record<string, string>; key: { tag: string } }
  expect(Buffer.isBuffer(decoded.buf)).toBe(true)
  expect(decoded.buf.buffer).toBeInstanceOf(ArrayBuffer)
  expect(decoded.buf.toString('hex')).toBe('cafebabe')
  expect(Buffer.isBuffer(decoded.bytes)).toBe(false)
  expect(decoded.bytes.buffer).toBeInstanceOf(ArrayBuffer)
  expect(decoded.bytes).toEqual(new Uint8Array([1, 2, 3]))
  expect(Object.getPrototypeOf(decoded.env)).toBe(Object.prototype)
  expect(decoded.key).toEqual({ tag: 'hmac' })

  const plain = { type: 'started' }
  expect(worker.deserialize(plain)).toBe(plain)
})

describe('usesInspectorCoverage', () => {
  const poolOptions = (coverage: unknown) => ({ project: { vitest: { config: { coverage } } } }) as never

  test('is true only when coverage is enabled with a provider other than istanbul', () => {
    expect(usesInspectorCoverage(poolOptions(undefined))).toBe(false)
    expect(usesInspectorCoverage(poolOptions({ enabled: false, provider: 'v8' }))).toBe(false)
    expect(usesInspectorCoverage(poolOptions({ enabled: true, provider: 'istanbul' }))).toBe(false)
    expect(usesInspectorCoverage(poolOptions({ enabled: true, provider: 'v8' }))).toBe(true)
    expect(usesInspectorCoverage(poolOptions({ enabled: true, provider: 'custom' }))).toBe(true)
  })
})
