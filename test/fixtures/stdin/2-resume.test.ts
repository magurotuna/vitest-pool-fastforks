import { appendFileSync } from 'node:fs'
import { Socket } from 'node:net'
import { expect, test } from 'vitest'

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

test('process.stdin is a socket that does not end', async () => {
  expect(process.stdin).toBeInstanceOf(Socket)
  let ended = false
  process.stdin.on('end', () => {
    ended = true
  })
  process.stdin.on('data', () => {})
  process.stdin.resume()
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(ended).toBe(false)
  // Keep reading stdin after the file ends.
})
