import { appendFileSync, existsSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

const subdir = realpathSync.native(join(dirname(fileURLToPath(import.meta.url)), 'subdir'))

// The file ends in subdir, so 2-after-chdir.test.ts checks that the next file
// starts in the fixture directory again.
test('process.chdir() changes the working directory', () => {
  process.chdir(subdir)
  expect(realpathSync.native(process.cwd())).toBe(subdir)
  expect(resolve('marker.txt')).toBe(join(process.cwd(), 'marker.txt'))
  expect(existsSync('marker.txt')).toBe(true)
})

test('process.chdir() to a missing directory throws ENOENT', () => {
  expect(() => process.chdir(join(subdir, 'missing'))).toThrow(expect.objectContaining({ code: 'ENOENT' }))
  expect(realpathSync.native(process.cwd())).toBe(subdir)
})

test('import() resolves from the test file, not from the working directory', async () => {
  const { value } = await import('./helper.ts')
  expect(value).toBe(42)
})
