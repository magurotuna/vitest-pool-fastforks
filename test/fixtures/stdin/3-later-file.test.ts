import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { Socket } from 'node:net'
import { expect, test } from 'vitest'

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

// The earlier files used process.stdin, and 2-resume.test.ts did not stop
// reading it. This file must get a new stdin, as a new fork does.
test('a later file gets a new process.stdin that does not end', async () => {
  const stdin = process.stdin
  expect(stdin).toBeInstanceOf(Socket)
  expect(stdin.readableFlowing).toBe(null)
  expect(stdin.listenerCount('data')).toBe(0)
  let ended = false
  stdin.on('end', () => {
    ended = true
  })
  stdin.resume()
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(ended).toBe(false)
  stdin.pause()
})

test('a child process that inherits stdin gets the same pipe', () => {
  const name = execFileSync(process.execPath, ['-p', 'process.stdin.constructor.name'], {
    stdio: ['inherit', 'pipe', 'pipe'],
    encoding: 'utf8',
  })
  expect(name.trim()).toBe('Socket')
})
