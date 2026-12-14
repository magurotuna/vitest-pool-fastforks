import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { totalmem } from 'node:os'
import { describe, expect, test } from 'vite-plus/test'
import { availableMemory } from '../../src/memory-limit.ts'
import { FastForksPoolWorker, Host, defaultMemoryLimit, usesInspectorCoverage } from '../../src/pool.ts'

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

describe('defaultMemoryLimit', () => {
  const total = 8 * 2 ** 30
  const project = (
    projectConfig: { maxWorkers?: number } = {},
    vitestConfig: { maxWorkers?: number; watch?: boolean } = {},
  ) => ({ config: projectConfig, vitest: { config: vitestConfig } }) as never

  test('uses the maxWorkers of the project over the root maxWorkers', () => {
    expect(defaultMemoryLimit(project({ maxWorkers: 8 }, { maxWorkers: 2 }), undefined, total, 16)).toBe(2 ** 30)
    expect(defaultMemoryLimit(project({ maxWorkers: 2 }, { maxWorkers: 8 }), undefined, total, 16)).toBe(4 * 2 ** 30)
  })

  test('falls back to the root maxWorkers or the CPU count when the project maxWorkers is unset', () => {
    expect(defaultMemoryLimit(project({}, { maxWorkers: 4 }), undefined, total, 16)).toBe(2 * 2 ** 30)
    expect(defaultMemoryLimit(project({}, { watch: false }), undefined, total, 9)).toBe(2 ** 30)
    expect(defaultMemoryLimit(project({}, { watch: false }), undefined, total, 1)).toBe(total)
  })

  test('uses half of the available memory and the watch-mode worker count in watch mode', () => {
    expect(defaultMemoryLimit(project({}, { watch: true }), undefined, total, 8)).toBe(2 ** 30)
    expect(defaultMemoryLimit(project({}, { watch: true }), undefined, total, 1)).toBe(4 * 2 ** 30)
    expect(defaultMemoryLimit(project({ maxWorkers: 2 }, { maxWorkers: 8, watch: true }), undefined, total, 8)).toBe(
      2 * 2 ** 30,
    )
  })

  test('uses process.constrainedMemory() when it is lower than the system memory', () => {
    expect(defaultMemoryLimit(project({ maxWorkers: 4 }), 2 * 2 ** 30, total, 8)).toBe(0.5 * 2 ** 30)
    expect(defaultMemoryLimit(project({ maxWorkers: 4 }), 2 ** 64, total, 8)).toBe(2 * 2 ** 30)
    expect(defaultMemoryLimit(project({ maxWorkers: 4 }), 0, total, 8)).toBe(2 * 2 ** 30)
    expect(defaultMemoryLimit(project({ maxWorkers: 4 }), 0, 0, 8)).toBe(Number.POSITIVE_INFINITY)
    expect(defaultMemoryLimit(project({ maxWorkers: 4 }))).toBe(
      availableMemory(process.constrainedMemory?.(), totalmem()) / 4,
    )
  })
})
