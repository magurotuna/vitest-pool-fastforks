import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vite-plus/test'
import { prepareCacheDir } from '../../src/snapshot.ts'

// Windows has no user IDs or POSIX modes for these checks.
describe.skipIf(process.platform === 'win32')('prepareCacheDir', () => {
  let root: string
  let dir: string
  const mode = (path: string): number => statSync(path).mode & 0o777

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fastforks-cache-test-'))
    dir = join(root, 'cache')
  })
  afterEach(() => {
    // A test can leave a directory that the user cannot write to.
    if (existsSync(dir)) chmodSync(dir, 0o700)
    rmSync(root, { recursive: true, force: true })
  })

  test('makes a new directory that only the user can use', () => {
    expect(prepareCacheDir(dir)).toBe(true)
    expect(mode(dir)).toBe(0o700)
  })

  test('does not make a temporary directory that does not exist', () => {
    const missing = join(root, 'missing')
    expect(() => prepareCacheDir(join(missing, 'cache'))).toThrow(/ENOENT/)
    expect(existsSync(missing)).toBe(false)
  })

  test('keeps the files of a directory with mode 0700', () => {
    mkdirSync(dir, { mode: 0o700 })
    writeFileSync(join(dir, 'a.blob'), '')
    expect(prepareCacheDir(dir)).toBe(true)
    expect(existsSync(join(dir, 'a.blob'))).toBe(true)
  })

  test.each(['755', '775', '777', '500'])('rejects a directory with mode %s and does not change it', (octal) => {
    const other = parseInt(octal, 8)
    mkdirSync(dir)
    writeFileSync(join(dir, 'a.blob'), '')
    chmodSync(dir, other)
    expect(prepareCacheDir(dir)).toBe(false)
    expect(mode(dir)).toBe(other)
    expect(existsSync(join(dir, 'a.blob'))).toBe(true)
  })

  test('rejects a directory of another user', () => {
    mkdirSync(dir, { mode: 0o700 })
    expect(prepareCacheDir(dir, statSync(dir).uid + 1)).toBe(false)
  })

  test('rejects a symbolic link to a directory', () => {
    const target = join(root, 'target')
    mkdirSync(target, { mode: 0o700 })
    symlinkSync(target, dir)
    expect(prepareCacheDir(dir)).toBe(false)
  })

  test('rejects a file', () => {
    writeFileSync(dir, '', { mode: 0o700 })
    expect(prepareCacheDir(dir)).toBe(false)
  })

  test('getSnapshotBlob warns and returns no blob for a rejected directory', async () => {
    const target = join(root, 'target')
    mkdirSync(target, { mode: 0o700 })
    symlinkSync(target, join(root, `vitest-pool-fastforks-snapshot-${process.geteuid!()}`))
    vi.stubEnv('TMPDIR', root)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      vi.resetModules()
      const { getSnapshotBlob } = await import('../../src/snapshot.ts')
      expect(await getSnapshotBlob()).toBeUndefined()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('is not a directory that you own with mode 0700'))
    } finally {
      warn.mockRestore()
    }
  })
})

test('getSnapshotBlob stops a hung --build-snapshot process and removes the temporary file', async () => {
  const root = mkdtempSync(join(tmpdir(), 'fastforks-snapshot-timeout-'))
  const cacheRoot = join(root, 'tmp')
  mkdirSync(cacheRoot, { mode: 0o700 })
  const hungEntry = join(root, 'hung-snapshot-entry.cjs')
  const pidFile = join(root, 'pid')
  writeFileSync(
    hungEntry,
    [
      'const fs = require("node:fs")',
      'process.on("SIGTERM", () => {})',
      `fs.writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, String(process.pid))`,
      `fs.renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)})`,
      'setInterval(() => {}, 10_000)',
    ].join('\n'),
  )
  let pid: number | undefined
  try {
    vi.stubEnv('TMPDIR', cacheRoot)
    vi.stubEnv('TEMP', cacheRoot)
    vi.stubEnv('TMP', cacheRoot)
    vi.resetModules()
    const { getSnapshotBlob } = await import('../../src/snapshot.ts')
    expect(await getSnapshotBlob(2_000, hungEntry)).toBeUndefined()
    const raw = readFileSync(pidFile, 'utf8').trim()
    pid = Number(raw)
    expect(raw.length > 0 && Number.isInteger(pid) && pid > 0).toBe(true)
    expect(() => process.kill(pid!, 0)).toThrow()
    const dirs = readdirSync(cacheRoot)
    expect(dirs).toHaveLength(1)
    expect(readdirSync(join(cacheRoot, dirs[0]!))).toEqual([])
  } finally {
    if (pid !== undefined && Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
    rmSync(root, { recursive: true, force: true })
  }
})

describe('snapshot blob build and discard', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fastforks-blob-test-'))
    vi.stubEnv('TMPDIR', root)
    vi.stubEnv('TEMP', root)
    vi.stubEnv('TMP', root)
  })
  afterEach(() => {
    vi.doUnmock('node:fs')
    rmSync(root, { recursive: true, force: true })
  })

  test('builds a snapshot without inheriting NODE_OPTIONS and uses a NODE_OPTIONS-independent cache key', async () => {
    vi.stubEnv('NODE_OPTIONS', '--disable-proto=delete')
    vi.resetModules()
    const first = await import('../../src/snapshot.ts')
    const blob = await first.getSnapshotBlob()
    expect(blob).toBeDefined()
    expect(existsSync(blob!)).toBe(true)

    const output = execFileSync(
      process.execPath,
      [
        '--snapshot-blob',
        blob!,
        '-p',
        'JSON.stringify({ own: Object.hasOwn(Object.prototype, "__proto__"), proto: ({}).__proto__ === Object.prototype })',
      ],
      {
        env: { ...process.env, NODE_OPTIONS: '' },
        encoding: 'utf8',
      },
    )
    expect(JSON.parse(output.trim())).toEqual({ own: true, proto: true })

    vi.stubEnv('NODE_OPTIONS', '')
    vi.resetModules()
    const second = await import('../../src/snapshot.ts')
    expect(await second.getSnapshotBlob()).toBe(blob)
  })

  test('discardSnapshotBlob clears pending before removing the file and ignores rmSync lock errors', async () => {
    let failRemove = false
    vi.resetModules()
    vi.doMock('node:fs', async (importOriginal) => {
      const actual = await importOriginal<typeof import('node:fs')>()
      return {
        ...actual,
        rmSync: (path: Parameters<typeof actual.rmSync>[0], options?: Parameters<typeof actual.rmSync>[1]) => {
          if (failRemove) {
            const error: NodeJS.ErrnoException = new Error('EBUSY: resource busy or locked')
            error.code = 'EBUSY'
            throw error
          }
          actual.rmSync(path, options)
        },
      }
    })
    const snapshot = await import('../../src/snapshot.ts')
    const blob = await snapshot.getSnapshotBlob()
    expect(blob).toBeDefined()

    failRemove = true
    expect(() => snapshot.discardSnapshotBlob(blob!)).not.toThrow()
    expect(await snapshot.getSnapshotBlob()).toBeUndefined()
    expect(existsSync(blob!)).toBe(true)
  })
})
