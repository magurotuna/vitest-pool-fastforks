import { appendFileSync, existsSync, fstatSync, readFileSync, rmSync } from 'node:fs'
import { expect, test } from 'vitest'

// test/run.mjs checks that one child process runs all files.
appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)

const state = JSON.parse(readFileSync(new URL(`./state-${process.env.POOL}.json`, import.meta.url), 'utf8')) as {
  dir: string
  files: { fd: number; dev: string; ino: string }[]
}

// 1-open.test.ts left these descriptors open. This file removes the directory
// they used (which fails on Windows if a descriptor is still open), and checks
// that no descriptor still points to those files.
test('descriptors from the earlier file are closed and the directory can be removed', () => {
  rmSync(state.dir, { recursive: true })
  expect(existsSync(state.dir)).toBe(false)

  const stillOpen = state.files.filter(({ fd, dev, ino }) => {
    let st
    try {
      st = fstatSync(fd, { bigint: true })
    } catch (error) {
      expect(error).toMatchObject({ code: 'EBADF' })
      return false
    }
    // The number can be reused by another descriptor. Only a regular file
    // with the same device and inode (or zero links on a file system without
    // inodes) means that the old descriptor is still open.
    return st.isFile() && String(st.dev) === dev && (ino !== '0' ? String(st.ino) === ino : st.nlink === 0n)
  })
  expect(stillOpen).toEqual([])
})

// The pool must keep the descriptors of stdio and the IPC channel open.
test('inherited stdio and IPC descriptors stay open', () => {
  expect(() => fstatSync(0)).not.toThrow()
  expect(() => fstatSync(1)).not.toThrow()
  expect(() => fstatSync(2)).not.toThrow()
  expect(process.connected).toBe(true)
  expect(typeof process.send).toBe('function')

  process.stdout.write('AFTER-UNMANAGED-FDS-STDOUT\n')
  process.stderr.write('AFTER-UNMANAGED-FDS-STDERR\n')
})
