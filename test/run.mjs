// Runs each fixture with the forks pool and with this pool, and checks that
// both give the same status for every file and every test, and the same
// exit code.
//
// Usage: node test/run.mjs [--out <dir>] [--pools a,b] [fixture ...]
// Without fixtures, runs all of them. The fixtures run with
// `fallback: 'error'`, so a run that cannot use this pool fails.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

// name: [fixture directory, vitest arguments, environment variables]
const FIXTURES = {
  basic: ['basic', []],
  exit: ['exit', ['--maxWorkers=1']],
  'exit-parallel': ['exit', []],
  errors: ['errors', []],
  execargv: ['execargv', []],
  // Node.js removes the double quotes, and keeps the space in the path.
  'node-options': ['node-options', [], { NODE_OPTIONS: '--import="./setup file.mjs"' }],
  projects: ['projects', []],
  // One child process runs all files. The output of write.test.ts must reach
  // the main process after the earlier files end process.stdout and
  // process.stderr.
  stdio: ['stdio', ['--maxWorkers=1']],
  // One child process runs all files, so the later files get the stdin of a
  // child process that earlier files used.
  stdin: ['stdin', ['--maxWorkers=1']],
  // One worker. A child process that the first file starts exits after the
  // file ends, and must not stay a zombie.
  zombie: ['zombie', ['--maxWorkers=1']],
  // One child process runs both files, so the second file starts after the
  // first one changed the working directory.
  chdir: ['chdir', ['--maxWorkers=1']],
  // The setupFiles of lib1 and lib2 change the working directory, as the Vitest
  // docs suggest for projects. lib3 runs last and has no setupFiles.
  'chdir-projects': ['chdir-projects', ['--maxWorkers=1']],
  // One child process runs both files, so the second file starts after the
  // first one left a keep-alive connection open.
  fetch: ['fetch', ['--maxWorkers=1']],
  // One child process runs both files, so the second file starts after the
  // first one left descriptors and streams open.
  'unmanaged-fds': ['unmanaged-fds', ['--maxWorkers=1']],
  // One child process runs both files, so the second file starts after the
  // first one changed TZ, process.env, and the umask. Vitest starts with TZ=UTC.
  timezone: ['timezone', ['--maxWorkers=1'], { TZ: 'UTC' }],
  // TZ from the env option.
  'timezone-env': ['timezone', ['--maxWorkers=1'], { TZ: 'UTC', TZ_FROM_CONFIG: '1' }],
  // experimental.viteModuleRunner: false. One child process runs both files,
  // so the second file starts after the first one mocked modules.
  'no-module-runner': ['no-module-runner', ['--maxWorkers=1']],
  // One child process runs both files. With --no-isolate, the files share a
  // worker, so they share globalThis and worker fixtures.
  isolate: ['isolate', ['--maxWorkers=1'], { ISOLATE: '1' }],
  'isolate-false': ['isolate', ['--maxWorkers=1', '--no-isolate'], { ISOLATE: '0' }],
  // One child process runs both files, and each file starts a child process
  // that covers one branch of src/child.mjs.
  'coverage-subprocess': [
    'coverage-subprocess',
    ['--maxWorkers=1', '--coverage.enabled', '--coverage.provider=v8', '--coverage.autoAttachSubprocess'],
  ],
  handles: ['handles', []],
  process: ['process', []],
  'ipc-buffer': ['ipc-buffer', ['--maxWorkers=1']],
  'hook-globals': ['hook-globals', []],
  callbacks: ['callbacks', []],
  'freed-registry': ['freed-registry', ['--maxWorkers=1']],
  // The child process runs a GC after each of these files, so each file starts
  // with a small heap. gc stays hidden from the files.
  'gc-after-free': ['gc-after-free', ['--maxWorkers=1']],
  // With V8 coverage, the child process runs a GC after each free, even if the
  // heap grew by less than 128 MiB.
  'coverage-gc': ['coverage-gc', ['--maxWorkers=1', '--coverage.enabled', '--coverage.provider=v8']],
  // With these flags, the child process takes no gc, and does not crash.
  'gc-flags': ['gc-flags', []],
  changing: ['changing', ['--maxWorkers=1']],
  // One child process runs all files, so they share the resolve cache.
  'resolve-cache': ['resolve-cache', ['--maxWorkers=1']],
  // Two projects that differ only in the resolveCache option.
  'resolve-cache-option': ['resolve-cache-option', ['--maxWorkers=1']],
  // Two projects that differ only in the snapshot option, in both orders.
  'snapshot-option': ['snapshot-option', ['--maxWorkers=1'], { NODE_OPTIONS: '', REVERSE: '0' }],
  'snapshot-option-reverse': ['snapshot-option', ['--maxWorkers=1'], { NODE_OPTIONS: '', REVERSE: '1' }],
  // One child process runs all files, so a later file sees the cache that an
  // earlier file filled.
  'module-register': ['module-register', ['--maxWorkers=1']],
  'load-cache': ['load-cache', ['--maxWorkers=1']],
  'crash-on-create': ['crash-on-create', ['--maxWorkers=1']],
  'crash-on-free': ['crash-on-free', ['--maxWorkers=1']],
  // A --require or --import module that throws only in the Environment of a
  // test file. No test file starts, and the output has the error.
  'preload-throws': ['preload-throws', [], { PRELOAD: 'require' }],
  'preload-throws-import': ['preload-throws', [], { PRELOAD: 'import' }],
  'preload-throws-import-listener': ['preload-throws', [], { PRELOAD: 'import-listener' }],
  // An 'uncaughtException' listener handles the error. No test file starts,
  // and with this pool, the output has the cause.
  'preload-throws-listener': ['preload-throws', [], { PRELOAD: 'listener' }],
  'many-projects': ['many-projects', ['--maxWorkers=2']],
  // Each file writes process.pid. This pool must run them in one child process
  // for each of the 2 workers of the project: the first two files start at the
  // same time, so fewer means that the limit is too low.
  'host-limit': ['host-limit', []],
  // With this pool, the second file gets the error of an addon that is not
  // context-aware, and the error must contain the cause.
  'legacy-addon': ['legacy-addon', ['--maxWorkers=1']],
  'separate-configs': ['separate-configs', ['--maxWorkers=2']],
  inspect: ['inspect', ['--inspect=127.0.0.1:9339', '--no-file-parallelism']],
  inspector: ['inspector', ['--maxWorkers=1']],
  'inspector-freeze': ['inspector', ['--maxWorkers=1'], { FREEZE_FLAGS: '1' }],
  'coverage-v8': ['coverage', ['--maxWorkers=1', '--coverage.enabled', '--coverage.provider=v8']],
  'coverage-istanbul': ['coverage', ['--maxWorkers=1', '--coverage.enabled', '--coverage.provider=istanbul']],
}

// Text that the output of each pool must have: [stream, text]. With a third
// item, only the output of that pool must have the text.
const OUTPUT = {
  exit: [['stderr', 'REALLY-EXIT-STDERR', 'fastforks']],
  'exit-parallel': [['stderr', 'REALLY-EXIT-STDERR', 'fastforks']],
  'preload-throws': [['stderr', 'PRELOAD-THROWS: a --require module throws']],
  'preload-throws-import': [['stderr', 'PRELOAD-THROWS: an --import module throws']],
  'preload-throws-import-listener': [['stderr', 'PRELOAD-THROWS: an --import module throws']],
  'preload-throws-listener': [['stderr', "An 'uncaughtException' listener handled the error", 'fastforks']],
  'unmanaged-fds': [
    ['stdout', 'AFTER-UNMANAGED-FDS-STDOUT'],
    ['stderr', 'AFTER-UNMANAGED-FDS-STDERR'],
  ],
}

// Runs before Vitest starts with each pool.
let legacyAddonBuilt = false
const BEFORE = {
  'crash-on-free': (dir, pool) => {
    rmSync(join(dir, '.crash-on-free'), { force: true })
    rmSync(join(dir, `pids-${pool}`), { force: true })
  },
  'host-limit': (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  stdin: (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  zombie: (dir, pool) => rmSync(join(dir, `pid-${pool}`), { force: true }),
  chdir: (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'snapshot-option': (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'snapshot-option-reverse': (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  fetch: (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'unmanaged-fds': (dir, pool) => {
    rmSync(join(dir, `pids-${pool}`), { force: true })
    rmSync(join(dir, `state-${pool}.json`), { force: true })
  },
  timezone: (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'timezone-env': (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'no-module-runner': (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  isolate: (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'isolate-false': (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'ipc-buffer': (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'coverage-subprocess': (dir, pool) => rmSync(join(dir, `pids-${pool}`), { force: true }),
  'load-cache': async (dir, pool) => {
    rmSync(join(dir, `pids-${pool}`), { force: true })
    const pkgs = ['bom-shebang', 'dual-format', 'typeless'].map((name) => join(dir, 'node_modules', name))
    const newest = Math.max(...pkgs.flatMap((pkg) => readdirSync(pkg).map((name) => statSync(join(pkg, name)).ctimeMs)))
    const wait = newest + 2100 - Date.now()
    if (wait > 0) await delay(wait)
  },
  'legacy-addon': (dir, pool) => {
    rmSync(join(dir, `hints-${pool}`), { force: true })
    if (legacyAddonBuilt) return
    legacyAddonBuilt = true
    const nodeGyp = createRequire(import.meta.url).resolve('node-gyp/bin/node-gyp.js')
    execFileSync(process.execPath, [nodeGyp, 'rebuild'], { cwd: dir, stdio: 'pipe' })
  },
  // Files in node_modules that exist before Vitest starts. This pool keeps a
  // file that did not change in the 2 seconds before, so wait longer.
  changing: async (dir) => {
    const generated = join(dir, 'generated')
    for (const name of [
      'node_modules/existing',
      'node_modules/existing-typeless',
      'node_modules/moved',
      'node_modules/unchanged',
      'moved-old',
      'staged',
    ]) {
      rmSync(join(generated, name), { recursive: true, force: true })
    }
    for (const [file, value] of [
      ['node_modules/existing/index.cjs', 'old'],
      ['node_modules/existing-typeless/index.js', 'old'],
      ['node_modules/moved/index.cjs', 'old'],
      ['node_modules/unchanged/index.cjs', 'kept'],
      ['staged/index.cjs', 'new'],
    ]) {
      mkdirSync(dirname(join(generated, file)), { recursive: true })
      writeFileSync(join(generated, file), `module.exports = "${value}"\n`)
    }
    writeFileSync(join(generated, 'node_modules/existing-typeless/package.json'), '{"name":"existing-typeless"}\n')
    await delay(2100)
  },
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, pools: { type: 'string', default: 'forks,fastforks' } },
})
const root = dirname(fileURLToPath(import.meta.url))
const out = resolve(values.out ?? join(root, '.results'))
const pools = values.pools.split(',')
const fallback = process.env.FASTFORKS_FALLBACK ?? 'error'
const vitest = join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs')
const vitestMajor = Number(
  JSON.parse(readFileSync(join(dirname(vitest), 'package.json'), 'utf8')).version.split('.')[0],
)

const { VSCODE_INSPECTOR_OPTIONS: _, ...baseEnv } = process.env
let failed = false
for (const name of positionals.length ? positionals : Object.keys(FIXTURES)) {
  const [fixture, args, env = {}] = FIXTURES[name]
  const dir = join(out, name)
  mkdirSync(dir, { recursive: true })
  const results = {}
  for (const pool of pools) {
    await BEFORE[name]?.(join(root, 'fixtures', fixture), pool)
    const report = join(dir, `${pool}.json`)
    // A run that hangs writes no report. Do not read the one of an earlier run.
    rmSync(report, { force: true })
    const run = spawnSync(
      process.execPath,
      [
        vitest,
        'run',
        '--configLoader',
        'runner',
        '--reporter=verbose',
        '--reporter=json',
        `--outputFile.json=${report}`,
        `--coverage.reportsDirectory=${join(dir, `${pool}-coverage`)}`,
        ...args,
      ],
      {
        cwd: join(root, 'fixtures', fixture),
        env: { ...baseEnv, ...env, POOL: pool, FASTFORKS_FALLBACK: fallback },
        encoding: 'utf8',
        timeout: 120_000,
      },
    )
    writeFileSync(join(dir, `${pool}.stdout`), run.stdout ?? '')
    writeFileSync(join(dir, `${pool}.stderr`), run.stderr ?? '')
    let parsed
    try {
      parsed = summarize(JSON.parse(readFileSync(report, 'utf8')))
    } catch (error) {
      parsed = { error: `no report: ${error.message}` }
    }
    results[pool] = {
      code: run.status,
      signal: run.signal,
      ...parsed,
      coverage: args.includes('--coverage.enabled') ? coverageCounts(join(dir, `${pool}-coverage`)) : undefined,
      stdout: run.stdout ?? '',
      stderr: run.stderr ?? '',
    }
  }
  const [base, ...others] = pools
  for (const pool of others) {
    const diff = compare(results[base], results[pool])
    if (name === 'stdio') {
      for (const [stream, text] of [
        ['stdout', 'RAW-STDOUT'],
        ['stderr', 'RAW-STDERR'],
        ['stdout', 'PIPED-STDOUT'],
        ['stderr', 'PIPED-STDERR'],
        ['stdout', 'PIPED-STDOUT-AGAIN'],
      ]) {
        // A whole line: the code frame of an error also contains the text.
        for (const p of [base, pool]) {
          if (!results[p][stream].split(/\r?\n/).includes(text)) diff.push(`${p}: ${text} is missing from ${stream}`)
        }
      }
    }
    // The child process of each file covers one branch. Without coverage of
    // child processes, both pools give the same zero counts. Vitest 4 has no
    // coverage.autoAttachSubprocess.
    if (name === 'coverage-subprocess' && vitestMajor >= 5) {
      for (const p of [base, pool]) {
        const branches = JSON.stringify(JSON.parse(results[p].coverage['child.mjs'] ?? '{}').b?.['0'])
        if (branches !== '[1,1]') diff.push(`${p}: branch counts of child.mjs: ${branches}, not [1,1]`)
      }
    }
    for (const [stream, text, only] of OUTPUT[name] ?? []) {
      for (const p of [base, pool]) {
        if (only !== undefined && p !== only) continue
        if (
          only === 'fastforks' &&
          (process.env.VITEST_POOL_FASTFORKS === '0' ||
            results[p].stderr.includes('Using the "forks" pool instead.') ||
            (name === 'exit' && results[p].error))
        ) {
          continue
        }
        if (!results[p][stream].includes(text)) diff.push(`${p}: ${text} is missing from ${stream}`)
      }
    }
    // A file that never answers can still give the same results, after the
    // start timeout of Vitest. Vitest 4.0.9 also times out with forks in
    // exit-parallel, so report only a timeout that the base pool does not have.
    const timedOut = (p) =>
      ['stdout', 'stderr'].some((stream) => results[p][stream].includes('Timeout waiting for worker to respond'))
    if (timedOut(pool) && !timedOut(base)) diff.push(`${pool}: a worker did not respond`)
    const summary = `${results[pool].files ? Object.keys(results[pool].files).length : 0} files, exit ${results[base].code}/${results[pool].code}`
    if (diff.length) {
      failed = true
      console.log(`FAIL ${name} (${base} vs ${pool}, ${summary})`)
      for (const line of diff) console.log(`  ${line}`)
      console.log(`  stderr of ${pool}: ${results[pool].stderr.split('\n').slice(0, 15).join('\n    ')}`)
    } else {
      console.log(`same ${name} (${base} vs ${pool}, ${summary})`)
    }
  }
  // The pool starts a file again in a new child process if an earlier file
  // crashed the child process. It also starts again without the startup
  // snapshot if a child process that used the snapshot exited before it was
  // ready. So the results can be the same after a crash. Only the
  // crash-on-create and crash-on-free fixtures make a child process exit on
  // purpose outside a test file. The pool writes its warnings to stderr.
  for (const pool of pools) {
    const exitWarnings = results[pool].stderr
      .split(/\r?\n/)
      .filter((line) => /\[vitest-pool-fastforks\] A child process exited/.test(line))
    const nativeFastForks =
      pool === 'fastforks' &&
      process.env.VITEST_POOL_FASTFORKS !== '0' &&
      !results[pool].stderr.includes('Using the "forks" pool instead.')
    const validExitWarnings =
      nativeFastForks && name === 'crash-on-create'
        ? exitWarnings.length <= 1 &&
          exitWarnings.every((line) =>
            /^\[vitest-pool-fastforks\] A child process exited with exit code 139 after \d+ test files, before the next file started\. Starting the file in a new child process\.$/.test(
              line,
            ),
          )
        : nativeFastForks && name === 'crash-on-free'
          ? exitWarnings.length === 1 &&
            /^\[vitest-pool-fastforks\] A child process exited with exit code 134 when the pool freed the environment of test file .*1-crashes-on-free\.test\.ts\.$/.test(
              exitWarnings[0],
            )
          : exitWarnings.length === 0
    if (!validExitWarnings) {
      failed = true
      console.log(`FAIL ${name} (${pool}): unexpected child process exit warnings: ${JSON.stringify(exitWarnings)}`)
    }
  }
  // Each file of these fixtures writes process.pid, and this pool must run the
  // files in this number of child processes. host-limit: one for each worker.
  // stdin: if the free of a file that reads stdin fails, the pool starts a new
  // child process, and the later files pass there.
  // chdir: in more than one child process, the second file does not check that
  // the pool changed the working directory back.
  // fetch: in more than one child process, no file starts after a file that
  // left a connection open.
  // unmanaged-fds: in more than one child process, the second file does not
  // check the descriptors that the first file left open.
  // timezone: in more than one child process, the second file does not check
  // that the pool put TZ, process.env, and the umask back.
  // no-module-runner: in more than one child process, the second file does not
  // check that the mocks of the first file stay in that file.
  // isolate: a new child process would also give the second file a new
  // globalThis. With one child process, a new Environment must give it.
  // coverage-subprocess: the second file must run in the same child process,
  // after the pool reset process.env.
  // snapshot-option: one child process for each of the two projects.
  // With another fallback, the forks pool can run the files instead.
  const childProcesses = {
    'crash-on-free': 2,
    'host-limit': 2,
    stdin: 1,
    chdir: 1,
    fetch: 1,
    'unmanaged-fds': 1,
    timezone: 1,
    'timezone-env': 1,
    'no-module-runner': 1,
    isolate: 1,
    'isolate-false': 1,
    'ipc-buffer': 1,
    'coverage-subprocess': 1,
    'load-cache': 1,
    'snapshot-option': 2,
    'snapshot-option-reverse': 2,
  }[name]
  if (childProcesses !== undefined && pools.includes('fastforks') && fallback === 'error') {
    let pids
    try {
      pids = new Set(
        readFileSync(join(root, 'fixtures', fixture, 'pids-fastforks'), 'utf8')
          .split('\n')
          .filter(Boolean),
      )
    } catch (error) {
      failed = true
      console.log(`FAIL ${name} (fastforks): no pids: ${error.message}`)
    }
    if (pids && pids.size !== childProcesses) {
      failed = true
      console.log(`FAIL ${name} (fastforks): child processes that ran the files: ${pids.size}, not ${childProcesses}`)
    }
  }
  // Each file that gets the error writes a line, after it checks the error.
  // With another fallback, the forks pool can run the files instead.
  if (name === 'legacy-addon') {
    for (const [pool, expected] of [
      ['forks', 0],
      ['fastforks', 1],
    ]) {
      if (!pools.includes(pool) || (pool === 'fastforks' && fallback !== 'error')) continue
      const file = join(root, 'fixtures', fixture, `hints-${pool}`)
      const count = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).length : 0
      if (count !== expected) {
        failed = true
        console.log(`FAIL ${name} (${pool}): files that got the error: ${count}, not ${expected}`)
      }
    }
  }
}
process.exitCode = failed ? 1 : 0

function summarize(report) {
  const files = {}
  const tests = {}
  for (const file of report.testResults) {
    const path = file.name.replaceAll('\\', '/')
    files[path] = file.status
    for (const test of file.assertionResults) tests[`${path} > ${test.fullName}`] = test.status
  }
  return { files, tests, success: report.success }
}

// The hit counts of every statement, branch, and function, by file name.
function coverageCounts(dir) {
  try {
    const coverage = JSON.parse(readFileSync(join(dir, 'coverage-final.json'), 'utf8'))
    const counts = {}
    for (const [file, { s, b, f }] of Object.entries(coverage)) {
      counts[file.replaceAll('\\', '/').split('/').pop()] = JSON.stringify({ s, b, f })
    }
    return counts
  } catch (error) {
    return { error: error.message }
  }
}

function compare(a, b) {
  const diff = []
  // Some Vitest versions exit without a report (vitest 4.0.15 with the exit
  // fixture and one worker). That is the same result if both runs do it.
  if (a.error && b.error) return a.code === b.code ? [] : [`exit code: ${a.code} -> ${b.code}`]
  if (a.error || b.error) return [a.error, b.error].filter(Boolean)
  for (const file of new Set([...Object.keys(a.coverage ?? {}), ...Object.keys(b.coverage ?? {})])) {
    if (a.coverage[file] !== b.coverage[file]) diff.push(`coverage ${file}: ${a.coverage[file]} -> ${b.coverage[file]}`)
  }
  if (a.code !== b.code) diff.push(`exit code: ${a.code} -> ${b.code}`)
  if (a.success !== b.success) diff.push(`success: ${a.success} -> ${b.success}`)
  for (const kind of ['files', 'tests']) {
    for (const key of new Set([...Object.keys(a[kind]), ...Object.keys(b[kind])])) {
      if (a[kind][key] !== b[kind][key]) diff.push(`${kind} ${key}: ${a[kind][key]} -> ${b[kind][key]}`)
    }
  }
  return diff
}
