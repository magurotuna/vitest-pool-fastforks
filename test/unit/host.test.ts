import { spawn, type ChildProcess } from 'node:child_process'
import { generateKeySync } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { PassThrough, Writable } from 'node:stream'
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

const mocked = vi.hoisted(() => ({
  fork: undefined as ((...args: Parameters<typeof import('node:child_process').fork>) => ChildProcess) | undefined,
}))

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>()
  return {
    ...actual,
    fork: (...args: Parameters<typeof actual.fork>) => (mocked.fork ? mocked.fork(...args) : actual.fork(...args)),
  }
})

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
        'const { spawn } = require("node:child_process")',
        'process.on("SIGTERM", () => {})',
        `const pidsFile = ${JSON.stringify(pidsFile)}`,
        'fs.appendFileSync(pidsFile, process.pid + "\\n")',
        'const mode = process.env.FAKE_HOST_MODE',
        'if (mode === "hang-ready") {',
        '  process.stderr.write("STARTUP-STDERR\\n")',
        '  setInterval(() => {}, 10_000)',
        '} else if (mode === "hang-create") {',
        '  process.send({ __fastforks_ctl: "ready" })',
        '  setInterval(() => {}, 10_000)',
        '} else if (mode === "grandchild-stderr") {',
        '  const child = spawn(process.execPath, ["-e", "setInterval(() => process.stderr.write(\\"AFTER-FLUSH\\\\n\\"), 100)"], { stdio: ["ignore", "ignore", "inherit"] })',
        '  fs.appendFileSync(pidsFile, child.pid + "\\n")',
        '  fs.writeSync(2, "STARTUP-TAIL-STDERR\\n")',
        '  process.reallyExit(1)',
        '} else {',
        '  process.send({ __fastforks_ctl: "ready" })',
        '  process.on("message", (m) => {',
        '    if (m.__fastforks_ctl === "create") {',
        '      process.send({ __fastforks_ctl: "created", id: m.id })',
        '      if (mode === "tail-stderr") {',
        '        fs.writeSync(2, "A".repeat(1024))',
        '        setTimeout(() => { fs.writeSync(2, "TAIL-STDERR-AFTER-READY\\n"); process.reallyExit(7) }, 5)',
        '      }',
        '    } else if (m.__fastforks_ctl === "free") {',
        '      process.send({ __fastforks_ctl: "freed", id: m.id, rss: 1, heap: { used: 1, limit: 100 } })',
        '    } else if (mode === "exit-on-msg" && m.__fastforks !== undefined) {',
        '      process.send({ __fastforks: m.__fastforks, msg: "exiting" }, () => process.reallyExit(7))',
        '    }',
        '  })',
        '}',
      ].join('\n'),
    )
  })

  afterEach(() => {
    mocked.fork = undefined
    vi.useRealTimers()
    for (const host of shared()?.allHosts ?? []) host.child.kill('SIGKILL')
    for (const pid of spawnedPids()) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
    rmSync(root, { recursive: true, force: true })
  })

  function createMockVitest(version = '5.1.0', customErrorStream?: Writable) {
    const closeHandlers: (() => Promise<void>)[] = []
    const outputStream = new PassThrough()
    const errorStream = customErrorStream ?? new PassThrough()
    let stderr = ''
    if (!customErrorStream) {
      errorStream.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8')
      })
    }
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

  test('worker.send() to an exiting child process holds pipe errors and does not throw after listener removal', async () => {
    const { poolOptions, context, hostsOfVitest } = createMockVitest()
    const worker1 = new FastForksPoolWorker(poolOptions('exit-on-msg'), context())
    await worker1.start()
    const child = hostsOfVitest()[0]!.child
    const childExited = once(child, 'exit')
    const onError = vi.fn()
    worker1.on('error', onError)
    const exiting = new Promise<void>((resolve) => {
      worker1.on('message', (msg) => {
        if (msg === 'exiting') resolve()
      })
    })
    worker1.send('trigger-exit' as never)
    await exiting
    worker1.off('error', onError)
    worker1.send({ payload: 'x'.repeat(4 * 1024 * 1024) } as never)
    if (child.connected) await once(child, 'disconnect')
    worker1.send({ afterDisconnect: true } as never)
    await childExited
    await worker1.stop()
    expect(onError).not.toHaveBeenCalled()

    const worker2 = new FastForksPoolWorker(poolOptions('exit-on-msg'), context())
    await worker2.start()
    const onActiveError = vi.fn()
    worker2.on('error', onActiveError)
    const exited = new Promise<[number | null, NodeJS.Signals | null]>((resolve) => {
      worker2.on('exit', (code, signal) => resolve([code, signal]))
    })
    worker2.on('message', (msg) => {
      if (msg === 'exiting') worker2.send({ payload: 'x'.repeat(4 * 1024 * 1024) } as never)
    })
    worker2.send('trigger-exit' as never)
    expect(await exited).toEqual([7, null])
    expect(onActiveError).not.toHaveBeenCalled()
    await worker2.stop()
  })

  test.each(['EPIPE', 'ERR_IPC_CHANNEL_CLOSED', 'ECONNRESET', 'EOF'])(
    'Host.onError holds %s and emits it only when the child stays alive and a listener exists',
    (code) => {
      vi.useFakeTimers()
      const fakeChild = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null }) as ChildProcess
      const registry = {
        hosts: new Set<Host>(),
        idle: [],
        waiters: [],
        limit: 1,
        starting: 0,
        memoryLimit: Infinity,
        closed: false,
        inRun: false,
        run: 0,
      }
      const pipeError = Object.assign(new Error('pipe broken'), { code })
      const host = new Host(fakeChild, 'key', registry)
      const onError = vi.fn()
      host.events.on('error', onError)
      host.onError(pipeError)
      vi.advanceTimersByTime(999)
      expect(onError).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(onError).toHaveBeenCalledWith(pipeError)

      const detached = new Host(fakeChild, 'key', registry)
      detached.onError(pipeError)
      expect(() => vi.advanceTimersByTime(1_000)).not.toThrow()
    },
  )

  test('cleans up registry slots on null-stdio spawn errors, ENOENT, and EPERM kill errors', async () => {
    const { vitest, poolOptions, context, hostsOfVitest, close } = createMockVitest()
    const initialMaxListeners = vitest.logger.outputStream.getMaxListeners()

    mocked.fork = () => {
      const fake = Object.assign(new EventEmitter(), {
        stdout: null,
        stderr: null,
        stdin: null,
        channel: null,
        pid: undefined,
        killed: false,
        exitCode: null,
        signalCode: null,
        kill: vi.fn(),
        send: vi.fn(),
      }) as unknown as ChildProcess
      process.nextTick(() => fake.emit('error', Object.assign(new Error('spawn EAGAIN'), { code: 'EAGAIN' })))
      return fake
    }
    await expect(new FastForksPoolWorker(poolOptions('ok'), context()).start()).rejects.toMatchObject({
      code: 'EAGAIN',
    })
    expect(shared().registries.get(vitest)?.hosts.size).toBe(0)
    expect(hostsOfVitest()).toHaveLength(0)

    mocked.fork = (_modulePath, args, forkOptions) =>
      spawn('/nonexistent-fastforks-node', args ?? [], { ...forkOptions, stdio: ['pipe', 'pipe', 'pipe', 'ipc'] })
    await expect(new FastForksPoolWorker(poolOptions('ok'), context()).start()).rejects.toMatchObject({
      code: 'ENOENT',
    })
    expect(shared().registries.get(vitest)?.hosts.size).toBe(0)
    expect(hostsOfVitest()).toHaveLength(0)
    expect(vitest.logger.outputStream.getMaxListeners()).toBe(initialMaxListeners)

    const kill = vi.fn((): boolean => {
      epermChild.emit('error', Object.assign(new Error('kill EPERM'), { code: 'EPERM', syscall: 'kill' }))
      return false
    })
    const epermChild = Object.assign(new EventEmitter(), {
      stdout: null,
      stderr: null,
      stdin: null,
      channel: null,
      pid: 99999,
      killed: false,
      exitCode: null,
      signalCode: null,
      kill,
      send: (_m: unknown, cb?: (err: Error | null) => void) => cb?.(null),
    }) as unknown as ChildProcess
    mocked.fork = () => {
      process.nextTick(() => epermChild.emit('message', { __fastforks_ctl: 'ready' }))
      return epermChild
    }
    await expect(new FastForksPoolWorker(poolOptions('ok'), context({ startTimeout: 50 })).start()).rejects.toThrow(
      'The child process did not create the environment in time',
    )
    expect(kill).toHaveBeenCalledOnce()
    expect(hostsOfVitest()).toHaveLength(0)

    mocked.fork = undefined
    const healthy = new FastForksPoolWorker(poolOptions('ok'), context())
    await healthy.start()
    await healthy.stop()
    await close()
  })

  test('flushes tail stderr under backpressure on exit and bounds startup flush when a grandchild inherits stderr', async () => {
    let stderrText = ''
    const slowStderr = new Writable({
      highWaterMark: 16,
      write(chunk: Buffer, _encoding, callback) {
        stderrText += chunk.toString('utf8')
        setTimeout(callback, 20)
      },
    })
    const { poolOptions, context } = createMockVitest('5.1.0', slowStderr)
    const worker = new FastForksPoolWorker(poolOptions('tail-stderr'), context())
    await worker.start()
    const exited = new Promise<number | null>((resolve) => worker.on('exit', (code) => resolve(code)))
    expect(await exited).toBe(7)
    await worker.stop()
    if (slowStderr.writableLength > 0) await once(slowStderr, 'drain')
    expect(stderrText).toContain('TAIL-STDERR-AFTER-READY\n')

    const inherited = createMockVitest()
    const beforePids = new Set(spawnedPids())
    const startedAt = performance.now()
    await expect(
      new FastForksPoolWorker(inherited.poolOptions('grandchild-stderr'), inherited.context()).start(),
    ).rejects.toThrow('The child process exited with exit code 1')
    expect(performance.now() - startedAt).toBeLessThan(5_000)
    expect(inherited.getStderr()).toContain('STARTUP-TAIL-STDERR\n')
    const grandchildPid = spawnedPids().find((pid) => !beforePids.has(pid) && isAlive(pid))
    await delay(150)
    expect(grandchildPid !== undefined && isAlive(grandchildPid)).toBe(true)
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

  test('serializes each env and execArgv object once and matches equal objects across runs', () => {
    let envSerializations = 0
    const env = {
      A: '1',
      toJSON() {
        envSerializations++
        return { A: '1' }
      },
    }
    const execArgv = ['--conditions=dev']
    const first = hostKey(poolOptions({ execArgv, env: env as never }), context())
    expect(hostKey(poolOptions({ execArgv, env: env as never }), context())).toBe(first)
    expect(envSerializations).toBe(1)
    expect(hostKey(poolOptions({ execArgv: ['--conditions=dev'], env: { A: '1' } }), context())).toBe(first)
    expect(hostKey(poolOptions({ execArgv: ['--conditions=dev'], env: { A: '2' } }), context())).not.toBe(first)
  })
})
