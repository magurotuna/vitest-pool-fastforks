import { appendFileSync, createReadStream, createWriteStream, fstatSync, mkdtempSync, openSync, open, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { expect, test } from 'vitest'

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

// The streams stay in this array, so the garbage collector does not close
// them before the Environment is freed.
const keptStreams: unknown[] = []

// This test leaves four descriptors open: two plain ones and two file streams.
// 2-after-open.test.ts checks that the pool closed them before the next file
// ran.
test('leaves file descriptors and file streams open', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fastforks-unmanaged-fds-'))
  writeFileSync(join(dir, 'read.txt'), 'hello world\n')

  const syncFd = openSync(join(dir, 'sync.txt'), 'w')
  const asyncFd = await new Promise<number>((resolve, reject) => {
    open(join(dir, 'async.txt'), 'w', (err, fd) => (err ? reject(err) : resolve(fd)))
  })

  const readStream = createReadStream(join(dir, 'read.txt'), { highWaterMark: 4 })
  await once(readStream, 'readable')
  expect(String(readStream.read())).toBe('hell')
  expect(typeof readStream.fd).toBe('number')

  const writeStream = createWriteStream(join(dir, 'write.txt'))
  await once(writeStream, 'open')
  await new Promise<void>((resolve, reject) => {
    writeStream.write('hello', (err) => (err ? reject(err) : resolve()))
  })
  expect(typeof writeStream.fd).toBe('number')

  keptStreams.push(readStream, writeStream)

  // Do not close any of the four descriptors or streams.
  const files = [syncFd, asyncFd, readStream.fd as number, writeStream.fd as number].map((fd) => {
    const st = fstatSync(fd, { bigint: true })
    return { fd, dev: String(st.dev), ino: String(st.ino) }
  })
  writeFileSync(new URL(`./state-${process.env.POOL}.json`, import.meta.url), JSON.stringify({ dir, files }))
})
