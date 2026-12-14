import { spawn } from 'node:child_process'
import { generateKeySync } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { serializeMessage } from '../../src/ipc.ts'
import { availableMemory } from '../../src/memory-limit.ts'
import {
  FastForksPoolWorker,
  Host,
  type PoolContext,
  defaultMemoryLimit,
  hostKey,
  usesInspectorCoverage,
} from '../../src/pool.ts'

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

describe('startup and teardown timeouts', () => {
  let root: string
  let hostScript: string
  let pidsFile: string
  const shared = () =>
    (globalThis as Record<symbol, { allHosts: Set<Host>; registries: WeakMap<object, { hosts: Set<Host> }> }>)[
      Symbol.for('vitest-pool-fastforks')
    ]!
  const isAlive = (pid: number): boolean => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const waitForExit = async (pid: number): Promise<void> => {
    for (let i = 0; i < 200 && isAlive(pid); i++) await delay(10)
    expect(isAlive(pid)).toBe(false)
  }
  const spawnedPids = (): number[] =>
    readFileSync(pidsFile, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map(Number)
      .filter((pid) => Number.isInteger(pid) && pid > 0)

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fastforks-host-test-'))
    pidsFile = join(root, 'pids')
    writeFileSync(pidsFile, '')
    hostScript = join(root, 'fake-host.cjs')
    writeFileSync(
      hostScript,
      [
        'const fs = require("node:fs")',
        'process.on("SIGTERM", () => {})',
        `fs.appendFileSync(${JSON.stringify(pidsFile)}, process.pid + "\\n")`,
        'const mode = process.env.FAKE_HOST_MODE',
        'if (mode === "hang-ready") {',
        '  process.stderr.write("STARTUP-STDERR\\n")',
        '  setInterval(() => {}, 10_000)',
        '} else if (mode === "hang-create") {',
        '  process.send({ __fastforks_ctl: "ready" })',
        '  setInterval(() => {}, 10_000)',
        '} else {',
        '  process.send({ __fastforks_ctl: "ready" })',
        '  process.on("message", (m) => {',
        '    if (m.__fastforks_ctl === "create") {',
        '      process.send({ __fastforks_ctl: "created", id: m.id })',
        '    } else if (m.__fastforks_ctl === "free") {',
        '      process.send({ __fastforks_ctl: "freed", id: m.id, rss: 1, heap: { used: 1, limit: 100 } })',
        '    }',
        '  })',
        '}',
      ].join('\n'),
    )
  })

  afterEach(() => {
    for (const host of shared()?.allHosts ?? []) host.child.kill('SIGKILL')
    for (const pid of spawnedPids()) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
    rmSync(root, { recursive: true, force: true })
  })

  function createMockVitest(version = '5.1.0') {
    const closeHandlers: (() => Promise<void>)[] = []
    const outputStream = new PassThrough()
    const errorStream = new PassThrough()
    let stderr = ''
    errorStream.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    const warn = vi.fn()
    const vitest = {
      version,
      config: { maxWorkers: 1, watch: false },
      logger: { outputStream, errorStream, warn },
      onClose: (fn: () => Promise<void>) => void closeHandlers.push(fn),
      waitForTestRunEnd: () => Promise.resolve(),
    }
    const poolOptions = (mode: string) =>
      ({
        distPath: root,
        execArgv: [],
        env: { FAKE_HOST_MODE: mode },
        project: { config: { maxWorkers: 1 }, vitest },
      }) as never
    const context = (overrides: Partial<PoolContext> = {}): PoolContext => ({
      addon: join(root, 'unused.node'),
      snapshot: false,
      memoryLimit: undefined,
      inspector: false,
      resolveCache: true,
      hostScript,
      ...overrides,
    })
    const hostsOfVitest = (): Host[] =>
      [...shared().allHosts].filter((host) => host.registry === shared().registries.get(vitest))
    const close = async (): Promise<void> => {
      await Promise.all(closeHandlers.map((fn) => fn()))
    }
    return { vitest, poolOptions, context, warn, getStderr: () => stderr, hostsOfVitest, close }
  }

  test('times out when a child process never becomes ready, kills it before close, and releases the slot', async () => {
    const { vitest, poolOptions, context, getStderr, hostsOfVitest, close } = createMockVitest()
    const worker1 = new FastForksPoolWorker(poolOptions('hang-ready'), context({ startTimeout: 1_500 }))
    await expect(worker1.start()).rejects.toThrow('The child process did not start in time')
    expect(shared().registries.get(vitest)?.hosts.size).toBe(0)
    const [hungPid] = spawnedPids()
    expect(hungPid).toBeDefined()
    await waitForExit(hungPid!)
    expect(getStderr()).toContain('STARTUP-STDERR')

    const worker2 = new FastForksPoolWorker(poolOptions('ok'), context())
    await worker2.start()
    await worker2.stop()
    await close()
    expect(hostsOfVitest()).toHaveLength(0)
  })

  test('times out when create hangs, kills the host before close, and releases the slot without warning', async () => {
    const { vitest, poolOptions, context, warn, hostsOfVitest, close } = createMockVitest()
    const worker1 = new FastForksPoolWorker(poolOptions('hang-create'), context({ startTimeout: 1_500 }))
    await expect(worker1.start()).rejects.toThrow('The child process did not create the environment in time')
    expect(shared().registries.get(vitest)?.hosts.size).toBe(0)
    await worker1.stop()
    expect(warn).not.toHaveBeenCalled()
    const [hungPid] = spawnedPids()
    expect(hungPid).toBeDefined()
    await waitForExit(hungPid!)

    const worker2 = new FastForksPoolWorker(poolOptions('ok'), context())
    await worker2.start()
    await worker2.stop()
    await close()
    expect(hostsOfVitest()).toHaveLength(0)
  })

  test('stops a child process and releases its slot when teardown hangs after a stop request', async () => {
    const { vitest, poolOptions, context, hostsOfVitest, close } = createMockVitest('5.1.0')
    const worker1 = new FastForksPoolWorker(poolOptions('ok'), context({ stopTimeout: 150 }))
    await worker1.start()
    const pid1 = hostsOfVitest()[0]!.child.pid!
    worker1.send({ __vitest_worker_request__: true, type: 'stop' } as never)
    await waitForExit(pid1)
    expect(shared().registries.get(vitest)?.hosts.size).toBe(0)

    const worker2 = new FastForksPoolWorker(poolOptions('ok'), context())
    await worker2.start()
    await worker2.stop()
    await close()
    expect(hostsOfVitest()).toHaveLength(0)
  })

  test('close stops a busy child process immediately on Vitest 5 when teardown skips worker.stop()', async () => {
    const { poolOptions, context, hostsOfVitest, close } = createMockVitest('5.1.0')
    const worker = new FastForksPoolWorker(poolOptions('ok'), context())
    await worker.start()
    const pid = hostsOfVitest()[0]!.child.pid!
    expect(isAlive(pid)).toBe(true)

    await close()
    expect(hostsOfVitest()).toHaveLength(0)
    expect(isAlive(pid)).toBe(false)
  })

  test('close on Vitest 4 lets an active file finish and stops a hung teardown after stopTimeout', async () => {
    const active = createMockVitest('4.0.15')
    const worker1 = new FastForksPoolWorker(active.poolOptions('ok'), active.context({ stopTimeout: 150 }))
    await worker1.start()
    const pid1 = active.hostsOfVitest()[0]!.child.pid!
    const closing = active.close()
    await delay(250)
    // No 'stop' request was sent yet, so the running test file is not killed.
    expect(isAlive(pid1)).toBe(true)
    await worker1.stop()
    await closing
    expect(isAlive(pid1)).toBe(false)

    const stalled = createMockVitest('4.0.15')
    const worker2 = new FastForksPoolWorker(stalled.poolOptions('ok'), stalled.context({ stopTimeout: 150 }))
    await worker2.start()
    const pid2 = stalled.hostsOfVitest()[0]!.child.pid!
    const stalledClosing = stalled.close()
    worker2.send({ __vitest_worker_request__: true, type: 'stop' } as never)
    await stalledClosing
    expect(stalled.hostsOfVitest()).toHaveLength(0)
    expect(isAlive(pid2)).toBe(false)
  })
})

describe('hostKey', () => {
  beforeEach(() => {
    vi.stubEnv('VITEST_POOL_FASTFORKS_INSPECTOR', '')
  })

  const poolOptions = (overrides: { execArgv?: string[]; env?: Record<string, string>; coverage?: unknown } = {}) =>
    ({
      execArgv: overrides.execArgv ?? [],
      env: overrides.env ?? {},
      project: { vitest: { config: { coverage: overrides.coverage } } },
    }) as never

  const context = (overrides: Partial<PoolContext> = {}): PoolContext => ({
    addon: '/pkg-a/fastforks.node',
    snapshot: true,
    memoryLimit: undefined,
    inspector: false,
    resolveCache: true,
    ...overrides,
  })

  test('separates hosts with and without the startup snapshot', () => {
    expect(hostKey(poolOptions(), context({ snapshot: true }))).not.toBe(
      hostKey(poolOptions(), context({ snapshot: false })),
    )
    expect(hostKey(poolOptions({ execArgv: ['--expose-gc'] }), context({ snapshot: true }))).not.toBe(
      hostKey(poolOptions({ execArgv: ['--expose-gc'] }), context({ snapshot: false })),
    )
  })

  test('uses the effective snapshot setting when flags turn off the snapshot blob', () => {
    const unsupportedArgv = poolOptions({ execArgv: ['--experimental-eventsource'] })
    expect(hostKey(unsupportedArgv, context({ snapshot: true }))).toBe(
      hostKey(unsupportedArgv, context({ snapshot: false })),
    )

    const unsupportedNodeOptions = poolOptions({ env: { NODE_OPTIONS: '--no-experimental-global-navigator' } })
    expect(hostKey(unsupportedNodeOptions, context({ snapshot: true }))).toBe(
      hostKey(unsupportedNodeOptions, context({ snapshot: false })),
    )
  })

  test('separates hosts from different package copies', () => {
    expect(hostKey(poolOptions(), context({ addon: '/pkg-a/fastforks.node' }))).not.toBe(
      hostKey(poolOptions(), context({ addon: '/pkg-b/fastforks.node' })),
    )
    expect(hostKey(poolOptions(), context({ hostScript: '/pkg-a/host.cjs' }))).not.toBe(
      hostKey(poolOptions(), context({ hostScript: '/pkg-b/host.cjs' })),
    )
  })

  test('separates execArgv, env, inspector, coverage, and resolveCache, and ignores memoryLimit', () => {
    const base = hostKey(poolOptions(), context())
    expect(hostKey(poolOptions({ execArgv: ['--expose-gc'] }), context())).not.toBe(base)
    expect(hostKey(poolOptions({ env: { A: '1' } }), context())).not.toBe(base)
    expect(hostKey(poolOptions(), context({ inspector: true }))).not.toBe(base)
    expect(hostKey(poolOptions({ coverage: { enabled: true, provider: 'v8' } }), context())).not.toBe(base)
    expect(hostKey(poolOptions(), context({ resolveCache: false }))).not.toBe(base)
    expect(hostKey(poolOptions(), context({ memoryLimit: 1024 }))).toBe(base)
  })
})
