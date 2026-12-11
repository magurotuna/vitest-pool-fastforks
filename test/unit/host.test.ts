import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { expect, test } from 'vite-plus/test'
import { FastForksPoolWorker, Host } from '../../src/pool.ts'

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

function makeWorkerHost(script: string) {
  const warnings: string[] = []
  const child = spawn(process.execPath, ['-e', `process.send({ __fastforks_ctl: 'ready' }); ${script}`], {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  const registry = {
    hosts: new Set<Host>(),
    idle: [] as Host[],
    waiters: [] as (() => void)[],
    limit: 1,
    starting: 0,
    memoryLimit: 1024 * 1024 * 1024,
    closed: false,
    inRun: true,
    run: 1,
  }
  const host = new Host(child, 'key', registry)
  registry.hosts.add(host)
  child.on('message', (m: { __fastforks_ctl?: string; id?: number } | null) => {
    if (m?.__fastforks_ctl) host.events.emit(`${m.__fastforks_ctl}:${m.id}`, m)
  })
  child.on('exit', (code, signal) => {
    host.exited = true
    host.exitReason = signal ? `with signal ${signal}` : `with exit code ${code}`
    registry.hosts.delete(host)
    host.events.emit('exit', code, signal)
  })
  const worker = new FastForksPoolWorker(
    {
      project: {
        vitest: {
          logger: { warn: (message: string) => warnings.push(message) },
          waitForTestRunEnd: () => new Promise(() => {}),
        },
      },
    } as never,
    {} as never,
  )
  Reflect.set(worker, 'host', host)
  return { child, host, worker, warnings }
}

function runRequest(filepath: string) {
  return {
    __vitest_worker_request__: true,
    type: 'run',
    context: { files: [{ filepath }] },
  } as never
}

test('stop() warns when the child process exits during free', async () => {
  const { child, host, worker, warnings } = makeWorkerHost(
    `process.on('message', (m) => { if (m.__fastforks_ctl === 'free') process.reallyExit(134) })`,
  )
  try {
    await host.waitFor('ready')
    const onExit = () => {}
    worker.on('exit', onExit)
    worker.send(runRequest('/suite/hash.test.ts'))
    worker.off('exit', onExit)
    await worker.stop()
    expect(warnings).toEqual([
      '[vitest-pool-fastforks] A child process exited with exit code 134 when the pool freed the environment of test file /suite/hash.test.ts.',
    ])
  } finally {
    child.kill('SIGKILL')
  }
})

test('stop() warns when the child process exits right after Vitest removes its exit listener', async () => {
  const { child, host, worker, warnings } = makeWorkerHost(`setTimeout(() => {}, 10_000)`)
  try {
    await host.waitFor('ready')
    const onExit = () => {}
    worker.on('exit', onExit)
    worker.send(runRequest('/suite/late.test.ts'))
    worker.off('exit', onExit)
    const exited = once(child, 'exit')
    child.kill('SIGKILL')
    await exited
    await worker.stop()
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('when the pool freed the environment of test file /suite/late.test.ts.')
  } finally {
    child.kill('SIGKILL')
  }
})

test('stop() does not warn again when Vitest already received the exit event', async () => {
  const { child, host, worker, warnings } = makeWorkerHost(`setTimeout(() => {}, 10_000)`)
  try {
    await host.waitFor('ready')
    let seen = false
    worker.on('exit', () => {
      seen = true
    })
    worker.send(runRequest('/suite/crash.test.ts'))
    const exited = once(child, 'exit')
    child.kill('SIGKILL')
    await exited
    await worker.stop()
    expect(seen).toBe(true)
    expect(warnings).toEqual([])
  } finally {
    child.kill('SIGKILL')
  }
})

test('stop() stops the child process without a warning when Vitest already received an error event', async () => {
  const { child, host, worker, warnings } = makeWorkerHost(`setTimeout(() => {}, 10_000)`)
  try {
    await host.waitFor('ready')
    const exited = once(child, 'exit')
    let seen = false
    let woken = false
    host.registry.waiters.push(() => {
      woken = true
    })
    worker.on('error', () => {
      seen = true
    })
    worker.on('exit', () => {})
    worker.send(runRequest('/suite/ipc-error.test.ts'))
    host.events.emit('error', new Error('write EPIPE'))
    await worker.stop()
    await exited
    expect(seen).toBe(true)
    expect(woken).toBe(true)
    expect(host.registry.hosts.has(host)).toBe(false)
    expect(warnings).toEqual([])
  } finally {
    child.kill('SIGKILL')
  }
})

test('stop() keeps all unique files of a shared environment and caps long lists', async () => {
  const { child, host, worker, warnings } = makeWorkerHost(
    `process.on('message', (m) => { if (m.__fastforks_ctl === 'free') process.reallyExit(134) })`,
  )
  try {
    await host.waitFor('ready')
    for (const file of [
      '/s/1.test.ts',
      '/s/2.test.ts',
      '/s/1.test.ts',
      '/s/3.test.ts',
      '/s/4.test.ts',
      '/s/5.test.ts',
    ]) {
      worker.send(runRequest(file))
    }
    await worker.stop()
    expect(warnings).toEqual([
      '[vitest-pool-fastforks] A child process exited with exit code 134 when the pool freed the environment of test files /s/1.test.ts, /s/2.test.ts, /s/3.test.ts, and 2 more.',
    ])
  } finally {
    child.kill('SIGKILL')
  }
})

test('stop() reports the exit code when the IPC channel closes right before exit', async () => {
  const { child, host, worker, warnings } = makeWorkerHost(
    `process.on('message', () => { process.disconnect(); setTimeout(() => process.reallyExit(134), 30) })`,
  )
  try {
    await host.waitFor('ready')
    const disconnected = once(child, 'disconnect')
    worker.send(runRequest('/suite/win-race.test.ts'))
    await disconnected
    await worker.stop()
    expect(warnings).toEqual([
      '[vitest-pool-fastforks] A child process exited with exit code 134 when the pool freed the environment of test file /suite/win-race.test.ts.',
    ])
  } finally {
    child.kill('SIGKILL')
  }
})

test('stop() kills and reports a child process that closes its channel and hangs', async () => {
  const { child, host, worker, warnings } = makeWorkerHost(
    `process.on('message', () => { process.disconnect(); setTimeout(() => {}, 10_000) })`,
  )
  try {
    await host.waitFor('ready')
    const disconnected = once(child, 'disconnect')
    const exited = once(child, 'exit')
    let woken = false
    host.registry.waiters.push(() => {
      woken = true
    })
    worker.send(runRequest('/suite/hung.test.ts'))
    await disconnected
    await worker.stop()
    expect(woken).toBe(true)
    expect(host.registry.hosts.has(host)).toBe(false)
    await exited
    expect(warnings).toEqual([
      '[vitest-pool-fastforks] A child process did not finish freeing the environment of test file /suite/hung.test.ts, so the pool stopped it.',
    ])
  } finally {
    child.kill('SIGKILL')
  }
})
