import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { test } from 'vitest'

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

// A CLI bridge that exits when its stdin closes (#49). With forks, stdin is a
// pipe that stays open, so the interface does not close.
test('a readline interface on process.stdin stays open', async () => {
  const rl = createInterface({ input: process.stdin })
  rl.on('close', () => setImmediate(() => process.exit(0)))
  await new Promise((resolve) => setTimeout(resolve, 200))
  rl.removeAllListeners('close')
  rl.close()
})
