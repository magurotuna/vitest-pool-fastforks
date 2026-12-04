import { appendFileSync, existsSync, realpathSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

// 1-chdir.test.ts ended in subdir. A new fork starts in the fixture directory,
// so this pool must change the working directory back after each file.
test('the next file starts in the fixture directory', () => {
  expect(realpathSync.native(process.cwd())).toBe(realpathSync.native(dirname(fileURLToPath(import.meta.url))))
  expect(existsSync('vitest.config.mjs')).toBe(true)
  expect(existsSync('marker.txt')).toBe(false)
})
