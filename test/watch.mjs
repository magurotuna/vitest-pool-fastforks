// Starts Vitest in watch mode with each pool, changes a source file, a file
// that a test requires, and a file in node_modules, and checks that every
// rerun reports the same result as with forks. For fastforks, also checks that
// unchanged files in node_modules stay cached across reruns without disk reads
// and modified files in node_modules are invalidated and read again.
//
// Usage: node test/watch.mjs [--pools a,b]
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs, stripVTControlCharacters } from 'node:util'

const { values } = parseArgs({ options: { pools: { type: 'string', default: 'forks,fastforks' } } })
const root = dirname(fileURLToPath(import.meta.url))
const vitest = join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')

// [[file to write, content], ...], the summary line that the run after the
// writes prints, and the node_modules files that fastforks must read from disk
// during that step. Vitest reruns only the affected test files, and it does
// not watch files that a test reads with require(), so the steps that change
// lib/required.cjs or node_modules also change the test file.
const STEPS = [
  [[], 'Tests  3 passed', ['unchanged', 'watched']],
  [[['src/value.ts', 'export const value = 2\n']], 'Tests  1 failed', []],
  [[['src/value.ts', 'export const value = 1\n']], 'Tests  1 passed', []],
  [
    [
      ['lib/required.cjs', 'module.exports = 2\n'],
      ['required.test.ts', requiredTest(2)],
    ],
    'Tests  1 failed',
    [],
  ],
  [
    [
      ['lib/required.cjs', 'module.exports = 1\n'],
      ['required.test.ts', requiredTest(1)],
    ],
    'Tests  1 passed',
    [],
  ],
  // Neither file in node_modules changed, so fastforks keeps both cached
  // without reading them from disk.
  [[['modules.test.ts', modulesTest(1)]], 'Tests  1 passed', []],
  // watched/index.cjs changed, so fastforks invalidates and reads only it from
  // disk, and keeps unchanged/index.cjs cached.
  [
    [
      ['node_modules/watched/index.cjs', 'module.exports = 2\n'],
      ['modules.test.ts', modulesTest(2)],
    ],
    'Tests  1 passed',
    ['watched'],
  ],
  [
    [
      ['node_modules/watched/index.cjs', 'module.exports = 3\n'],
      ['modules.test.ts', modulesTest(3)],
    ],
    'Tests  1 passed',
    ['watched'],
  ],
]

const TRACK_LOADS = `const { appendFileSync } = require("node:fs")
const { registerHooks } = require("node:module")
const { join } = require("node:path")

const log = join(__dirname, "loads.log")
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/node_modules/unchanged/index.cjs")) appendFileSync(log, "unchanged\\n")
    else if (url.endsWith("/node_modules/watched/index.cjs")) appendFileSync(log, "watched\\n")
    return nextLoad(url, context)
  },
})
`

function requiredTest(step) {
  return `import { createRequire } from "node:module"
import { expect, test } from "vitest"

// step ${step}
test("required", () => {
  expect(createRequire(import.meta.url)("./lib/required.cjs")).toBe(1)
})
`
}

function modulesTest(value) {
  return `import { createRequire } from "node:module"
import { expect, test } from "vitest"

// value ${value}
test("node_modules", () => {
  const require = createRequire(import.meta.url)
  expect(require("./node_modules/unchanged/index.cjs")).toBe("unchanged")
  expect(require("./node_modules/watched/index.cjs")).toBe(${value})
})
`
}

const results = {}
for (const pool of values.pools.split(',')) {
  results[pool] = await run(pool)
  console.log(`${pool}: ${results[pool].summaries.join(' / ')}`)
}
const [base, ...others] = Object.keys(results)
let failed = false
for (const pool of others) {
  const same = JSON.stringify(results[base].summaries) === JSON.stringify(results[pool].summaries)
  const expected = JSON.stringify(results[pool].summaries) === JSON.stringify(STEPS.map((s) => s[1]))
  console.log(`${same && expected ? 'same' : 'FAIL'} watch (${base} vs ${pool})`)
  failed ||= !(same && expected)
}
if (results.fastforks && process.env.VITEST_POOL_FASTFORKS !== '0') {
  const expectedLoads = STEPS.map((s) => s[2])
  const sameLoads = JSON.stringify(results.fastforks.loads) === JSON.stringify(expectedLoads)
  if (!sameLoads) {
    console.log(
      `FAIL watch cache (fastforks): got ${JSON.stringify(results.fastforks.loads)}, expected ${JSON.stringify(expectedLoads)}`,
    )
    failed = true
  }
}
process.exitCode = failed ? 1 : 0

async function run(pool) {
  // A copy, so that the test never changes the committed fixture.
  const dir = join(root, 'fixtures', `.watch-${pool}`)
  rmSync(dir, { recursive: true, force: true })
  cpSync(join(root, 'fixtures', 'watch'), dir, { recursive: true })
  mkdirSync(join(dir, 'lib'), { recursive: true })
  const loadsLog = join(dir, 'loads.log')
  writeFileSync(loadsLog, '')
  writeFileSync(join(dir, 'track-loads.cjs'), TRACK_LOADS)
  writeFileSync(
    join(dir, 'vitest.config.mjs'),
    `import { fileURLToPath } from "node:url"
import { pool } from "../pool.mjs"

export default {
  test: {
    pool: pool(),
    execArgv: ["--require", fileURLToPath(new URL("./track-loads.cjs", import.meta.url))],
  },
}
`,
  )
  // This pool keeps a file in node_modules that did not change in the 2
  // seconds before Vitest started, so wait longer.
  mkdirSync(join(dir, 'node_modules', 'unchanged'), { recursive: true })
  writeFileSync(join(dir, 'node_modules', 'unchanged', 'index.cjs'), 'module.exports = "unchanged"\n')
  mkdirSync(join(dir, 'node_modules', 'watched'), { recursive: true })
  writeFileSync(join(dir, 'node_modules', 'watched', 'index.cjs'), 'module.exports = 1\n')
  await new Promise((resolve) => setTimeout(resolve, 2100))
  // One worker. The pool reuses the child process that finished last, so a
  // run of one test file uses the child process of the run before.
  const child = spawn(process.execPath, [vitest, '--configLoader', 'runner', '--watch', '--maxWorkers=1'], {
    cwd: dir,
    env: { ...process.env, POOL: pool, FASTFORKS_FALLBACK: 'error', CI: '' },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => (output += chunk))
  child.stderr.on('data', (chunk) => (output += chunk))
  const summaries = []
  const loads = []
  try {
    for (const [writes] of STEPS) {
      output = ''
      if (writes.length > 0) writeFileSync(loadsLog, '')
      for (const [file, content] of writes) writeFileSync(join(dir, file), content)
      summaries.push(await waitForSummary(() => output))
      loads.push(readFileSync(loadsLog, 'utf8').split('\n').filter(Boolean))
    }
  } finally {
    // Windows cannot delete the directory while a process uses it, so wait
    // for Vitest to exit, and retry while its child processes exit.
    const exited = new Promise((resolve) => child.once('exit', resolve))
    child.kill()
    await exited
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  }
  return { summaries, loads }
}

async function waitForSummary(read) {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const text = stripVTControlCharacters(read())
    const match = /Tests {2}[^\n]*?(?=\s*\(\d+\))/.exec(text)
    if (match && /(Waiting|Watching) for file changes/.test(text)) return match[0].trim()
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return `timeout: ${read().slice(-500)}`
}
