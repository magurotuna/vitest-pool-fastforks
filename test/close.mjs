// Starts Vitest with this pool in one process, as a program can, and checks
// that close() returns and that no child process of the pool is left:
// - after a run, 2 times in one process
// - while a test file runs
// - while a test file waits for the child process of another file
// - when a child process does not exit on SIGTERM, also after the memory
//   limit stopped it
// - when Vitest's PoolRunner.stop() fails before worker.stop() (as after
//   STOP_TIMEOUT when an environment's teardown() hangs)
// - with --cpu-prof, the child process writes its profile
//
// Usage: node test/close.mjs
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createVitest } from 'vitest/node'
import { fastForks } from 'vitest-pool-fastforks'

const root = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'close')
const shared = () => globalThis[Symbol.for('vitest-pool-fastforks')]

function start(include, options = {}, config = {}) {
  return createVitest('test', {
    root,
    config: false,
    watch: false,
    reporters: [],
    include: [include],
    pool: fastForks({ fallback: 'error', ...options }),
    ...config,
  })
}

function fail(message) {
  console.error(message)
  for (const host of shared()?.allHosts ?? []) host.child.kill('SIGKILL')
  process.exit(1)
}

async function close(vitest, name) {
  const pids = [...(shared()?.allHosts ?? [])].map((host) => host.child.pid)
  if (pids.length === 0) fail(`${name}: the pool did not start a child process`)
  const closed = await Promise.race([vitest.close().then(() => true), delay(10_000, false)])
  if (!closed) fail(`${name}: close() did not return in 10 seconds`)
  const alive = pids.filter((pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  })
  if (alive.length > 0) fail(`${name}: ${alive.length} child processes are alive after close: ${alive.join(', ')}`)
}

for (let run = 1; run <= 2; run++) {
  const vitest = await start('fast.test.ts')
  await vitest.start()
  await close(vitest, `after run ${run}`)
}

{
  const marker = join(mkdtempSync(join(tmpdir(), 'fastforks-close-')), 'started')
  process.env.FASTFORKS_CLOSE_MARKER = marker
  const vitest = await start('slow.test.ts')
  const running = vitest.start().catch(() => {})
  for (let i = 0; i < 1000 && !existsSync(marker); i++) await delay(10)
  if (!existsSync(marker)) fail('while a file runs: the test file did not start')
  await close(vitest, 'while a file runs')
  await running
}

// With one worker, the second file waits for the child process during the
// free of the first file. Vitest 4 closes the pool during this wait.
{
  const marker = join(mkdtempSync(join(tmpdir(), 'fastforks-close-')), 'started')
  process.env.FASTFORKS_CLOSE_MARKER = marker
  const vitest = await start('slow-free-*.test.ts', {}, { maxWorkers: 1 })
  const exitCode = process.exitCode
  const running = vitest.start().catch(() => {})
  const waits = () => (shared()?.registries.get(vitest)?.waiters.length ?? 0) > 0
  for (let i = 0; i < 1000 && !waits(); i++) await delay(10)
  if (!waits()) fail('while a file waits: no test file waited for a child process')
  await close(vitest, 'while a file waits')
  // In Vitest 4, the second file starts during close(), and close() returns
  // after the exit of its child process.
  if (shared().allHosts.size > 0) fail('while a file waits: a child process is alive after close')
  await running
  // In Vitest 4, the second file can fail: its transformed code is already
  // gone. Vitest sets process.exitCode for it. In Vitest 5, both files pass.
  const vitest4 = vitest.version.startsWith('4.')
  const passed = vitest.state.getFiles().filter((file) => file.result?.state === 'pass').length
  if (passed < (vitest4 ? 1 : 2)) fail(`while a file waits: only ${passed} test files passed`)
  if (vitest4) process.exitCode = exitCode
  else if (process.exitCode !== exitCode) fail(`while a file waits: Vitest set the exit code ${process.exitCode}`)
}

const nodeOptions = process.env.NODE_OPTIONS
for (const memoryLimit of [undefined, 1]) {
  // Only the child processes get the preload: this process already started.
  const preload = join(root, 'ignore-sigterm.cjs').replaceAll('\\', '/')
  process.env.NODE_OPTIONS = `${nodeOptions ?? ''} --require="${preload}"`
  const vitest = await start('fast.test.ts', { memoryLimit })
  await vitest.start()
  await close(vitest, memoryLimit === 1 ? 'SIGTERM ignored, after the memory limit' : 'SIGTERM ignored')
  if (nodeOptions === undefined) delete process.env.NODE_OPTIONS
  else process.env.NODE_OPTIONS = nodeOptions
}

// If an environment's teardown() times out at STOP_TIMEOUT, Vitest's
// PoolRunner.stop() rejects before it calls worker.stop(), leaving the child
// process busy when Vitest 5 calls close().
{
  const base = fastForks({ fallback: 'error' })
  const pool = {
    ...base,
    createPoolWorker(options) {
      const worker = base.createPoolWorker(options)
      const send = worker.send.bind(worker)
      worker.send = (message) => {
        if (message?.__vitest_worker_request__ && message.type === 'stop') {
          throw new Error('teardown timed out')
        }
        send(message)
      }
      return worker
    },
  }
  const preload = join(root, 'ignore-sigterm.cjs').replaceAll('\\', '/')
  process.env.NODE_OPTIONS = `${nodeOptions ?? ''} --require="${preload}"`
  const vitest = await createVitest('test', {
    root,
    config: false,
    watch: false,
    reporters: [],
    include: ['fast.test.ts'],
    pool,
  })
  vitest.logger.error = () => {}
  if (!vitest.version.startsWith('4.')) {
    await vitest.start()
    await close(vitest, 'when PoolRunner.stop() skips worker.stop()')
  } else {
    await vitest.close()
  }
  if (nodeOptions === undefined) delete process.env.NODE_OPTIONS
  else process.env.NODE_OPTIONS = nodeOptions
}

// The child process exits on SIGTERM and writes its profile. On Windows,
// kill() ends a process without an exit.
if (process.platform !== 'win32') {
  const dir = mkdtempSync(join(tmpdir(), 'fastforks-prof-')).replaceAll('\\', '/')
  process.env.NODE_OPTIONS = `${nodeOptions ?? ''} --cpu-prof --cpu-prof-dir="${dir}"`
  const vitest = await start('fast.test.ts')
  await vitest.start()
  await close(vitest, '--cpu-prof')
  if (nodeOptions === undefined) delete process.env.NODE_OPTIONS
  else process.env.NODE_OPTIONS = nodeOptions
  if (readdirSync(dir).length === 0) fail('--cpu-prof: the child process wrote no profile')
}

console.log('same close (no child process left after any run)')
