// Checks the addon without Vitest. Each check runs in its own child process:
// - free() from a thread pool callback of the host, when a request of the
//   Environment completes in the same batch of thread pool callbacks. When
//   free() freed the Environment inside the callback, this check hung: the
//   inner uv_run() did not see the completion of that request.
// - A normal exit after free(). When the addon destroyed its v8::Global
//   handles after Node.js disposed the isolate, this check crashed.
// - free() of an Environment that left file descriptors open with fs.open(),
//   fs.openSync(), fs.createReadStream(), and fs.createWriteStream().
// - free() of an Environment whose child process still runs, or exited.
// - On Linux, SIGCHLD stays caught after a child process exits, but only after
//   keepSigchldHandler().
//
// Usage: node test/addon.mjs
import { fork, spawn, spawnSync } from 'node:child_process'
import { closeSync, fstatSync, mkdtempSync, openSync, readFileSync, rmSync, stat, writeFileSync } from 'node:fs'
import { constants, tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getHeapStatistics } from 'node:v8'

const self = fileURLToPath(import.meta.url)
const addonPath = fileURLToPath(new URL('../build/Release/fastforks.node', import.meta.url))
// EnvironmentFlags: kOwnsProcessState, kTrackUnmanagedFds, and
// kNoCreateInspector, as in host.cts.
const FLAGS = (1 << 1) | (1 << 4) | (1 << 9)
const { SIGCHLD } = constants.signals

// Creates an Environment that runs source, and returns its id and its
// fs.stat().
function create(addon, source = '') {
  const id = addon.create(FLAGS, [process.execPath, self], [])
  addon.load(id, `globalThis.guestStat = require('node:fs').stat; ${source}`)
  return { id, guestStat: addon.global(id).guestStat }
}

function busyWait(ms) {
  const end = performance.now() + ms
  while (performance.now() < end);
}

// Each check runs in a child process. The check passes only if the child
// process exits with code 0, and the done callback of free() sets that code.
const CHECKS = {
  'free() from a thread pool callback'(addon) {
    const { id, guestStat } = create(addon)
    stat(self, () => addon.free(id, () => process.exit(0)))
    guestStat(self, () => {})
    // The child process has one thread pool thread, so the two requests
    // complete in this order. The busy wait gives the thread time to complete
    // both before the event loop polls, so that their callbacks come in one
    // batch.
    busyWait(100)
  },
  'a normal exit after free()'(addon) {
    const guest = create(addon)
    // Keep the context reachable, so that the addon still holds a handle to it
    // at the exit.
    globalThis.guest = guest
    addon.free(guest.id, () => {
      process.exitCode = 0
    })
    // The child process exits when the event loop has no more work.
  },
  'free() closes tracked file descriptors and keeps inherited ones'(addon) {
    const checkName = 'free() closes tracked file descriptors and keeps inherited ones'
    if (!process.connected) {
      let gotMessage = false
      const child = fork(self, [checkName], {
        stdio: ['pipe', 'inherit', 'inherit', 'ipc'],
      })
      child.on('message', (message) => {
        if (message === 'ok') gotMessage = true
      })
      child.on('close', (code, signal) => {
        process.exit(code === 0 && signal === null && gotMessage ? 0 : 1)
      })
      return
    }
    const dir = mkdtempSync(join(tmpdir(), 'fastforks-addon-fds-'))
    writeFileSync(join(dir, 'read.txt'), 'hello world\n')
    let hostFd = openSync(join(dir, 'host.txt'), 'w')
    const cleanup = (code) => {
      const fd = hostFd
      hostFd = -1
      if (fd !== -1) closeSync(fd)
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch (error) {
        void error
      }
      process.exit(code)
    }
    const { id } = create(
      addon,
      `
      const fs = require('node:fs')
      const { once } = require('node:events')
      const { join } = require('node:path')
      const dir = ${JSON.stringify(dir)}
      globalThis.opened = (async () => {
        const syncFd = fs.openSync(join(dir, 'sync.txt'), 'w')
        const asyncFd = await new Promise((resolve, reject) =>
          fs.open(join(dir, 'async.txt'), 'w', (err, fd) => (err ? reject(err) : resolve(fd))),
        )
        const readStream = fs.createReadStream(join(dir, 'read.txt'), { highWaterMark: 4 })
        await once(readStream, 'readable')
        readStream.read()
        const writeStream = fs.createWriteStream(join(dir, 'write.txt'))
        await once(writeStream, 'open')
        await new Promise((resolve, reject) =>
          writeStream.write('hello', (err) => (err ? reject(err) : resolve())),
        )
        globalThis.streams = [readStream, writeStream]
        return [syncFd, asyncFd, readStream.fd, writeStream.fd]
      })()
      `,
    )
    addon
      .global(id)
      .opened.then((fds) => {
        for (const fd of fds) fstatSync(fd)
        addon.free(id, () => {
          try {
            for (const fd of fds) {
              let code
              try {
                fstatSync(fd)
              } catch (error) {
                code = error.code
              }
              if (code !== 'EBADF') cleanup(1)
            }
            for (const fd of [0, 1, 2, hostFd]) fstatSync(fd)
            closeSync(hostFd)
            hostFd = -1
            rmSync(dir, { recursive: true })
            process.send('ok', (error) => process.exit(error ? 1 : 0))
          } catch {
            cleanup(1)
          }
        })
      })
      .catch(() => cleanup(1))
  },
  'externalString() decodes UTF-8 like TextDecoder across views and buffers'(addon) {
    const decoder = new TextDecoder()
    const cases = [
      Buffer.alloc(0),
      Buffer.from('export const value = 1234567890\n'),
      Buffer.from('\ufeff'),
      Buffer.from('\ufeff#!/usr/bin/env node\nexport const value = 1\n'),
      Buffer.from('\ufeff\ufeffexport const value = 1\n'),
      Buffer.from('\ufeff日本語 — 🚀\n'),
      Buffer.from([0xef, 0xbb]),
      Buffer.from('Latin-1: café © £ ÿ \u00a0'),
      Buffer.from('BMP: 日本語 — ✓ ☃ \ufffd'),
      Buffer.from('Astral: 🚀🎉 𝕏 𐍈'),
      Buffer.from([0x80]),
      Buffer.from([0xc0, 0xaf]),
      Buffer.from([0xe0, 0x80, 0x80]),
      Buffer.from([0xed, 0xa0, 0x80]),
      Buffer.from([0xf4, 0x90, 0x80, 0x80]),
      Buffer.from([0xe2, 0x82]),
      Buffer.from([0xf0, 0x9f, 0x9a]),
      Buffer.from([0xf0, 0x9f, 0x41]),
    ]
    for (const buf of cases) {
      if (addon.externalString(buf) !== decoder.decode(buf)) process.exit(1)
    }
    const padded = Buffer.from('xx🚀caféxx')
    const slice = padded.subarray(2, padded.length - 2)
    const view = new DataView(padded.buffer, padded.byteOffset + 2, padded.length - 4)
    if (addon.externalString(slice) !== '🚀café') process.exit(1)
    if (addon.externalString(view) !== '🚀café') process.exit(1)
    const bomPadded = Buffer.from('xx\ufeff#!/usr/bin/env node\nxx')
    const bomSlice = bomPadded.subarray(2, bomPadded.length - 2)
    const bomView = new DataView(bomPadded.buffer, bomPadded.byteOffset + 2, bomPadded.length - 4)
    if (addon.externalString(bomSlice) !== decoder.decode(bomSlice)) process.exit(1)
    if (addon.externalString(bomView) !== decoder.decode(bomView)) process.exit(1)
    const ab = new Uint8Array([0x61, 0x62, 0x63]).buffer
    const sab = new SharedArrayBuffer(2)
    new Uint8Array(sab).set([0x6f, 0x6b])
    if (addon.externalString(ab) !== 'abc') process.exit(1)
    if (addon.externalString(sab) !== 'ok') process.exit(1)
    const bomAb = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63]).buffer
    const bomSab = new SharedArrayBuffer(5)
    new Uint8Array(bomSab).set([0xef, 0xbb, 0xbf, 0x6f, 0x6b])
    if (addon.externalString(bomAb) !== 'abc') process.exit(1)
    if (addon.externalString(bomSab) !== 'ok') process.exit(1)
    const detached = new ArrayBuffer(4)
    const detachedView = new Uint8Array(detached)
    structuredClone(detached, { transfer: [detached] })
    if (addon.externalString(detached) !== '') process.exit(1)
    if (addon.externalString(detachedView) !== '') process.exit(1)
    if (addon.externalString('kept') !== 'kept') process.exit(1)
    if (addon.externalString('\ufeffkept') !== '\ufeffkept') process.exit(1)
    if (addon.externalString(null) !== undefined) process.exit(1)
    for (let i = 0; i < 1000; i++) {
      const bytes = new Uint8Array(i % 73)
      for (let j = 0; j < bytes.length; j++) bytes[j] = (i * 131 + j * 17) & 0xff
      if (addon.externalString(bytes) !== decoder.decode(bytes)) process.exit(1)
    }
    const large = Buffer.alloc(4 * 1024 * 1024, 0x61)
    const largeWithBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), large])
    const heapBefore = getHeapStatistics().used_heap_size
    const external = addon.externalString(large)
    const externalFromBom = addon.externalString(largeWithBom)
    const heapDelta = getHeapStatistics().used_heap_size - heapBefore
    if (external.length !== large.length || external[0] !== 'a' || external.at(-1) !== 'a') process.exit(1)
    if (externalFromBom.length !== large.length || externalFromBom[0] !== 'a' || externalFromBom.at(-1) !== 'a') {
      process.exit(1)
    }
    if (heapDelta > 64 * 1024) process.exit(1)
    process.exit(0)
  },
}

if (process.platform !== 'win32') {
  // done(true) makes the pool stop the host, so that the child does not stay
  // a zombie of the host after it exits.
  CHECKS['free() reports a child process that still runs'] = (addon) => {
    const { id } = create(
      addon,
      `globalThis.child = require('node:child_process').spawn('sleep', ['5'], { stdio: 'ignore' })`,
    )
    const { pid } = addon.global(id).child
    addon.free(id, (running) => {
      process.kill(pid)
      if (running) process.exit(0)
    })
  }
  CHECKS['free() does not report a child process that exited'] = (addon) => {
    const { id } = create(
      addon,
      `globalThis.exited = require('node:events').once(require('node:child_process').spawn('true'), 'exit')`,
    )
    addon.global(id).exited.then(() =>
      addon.free(id, (running) => {
        if (running === false) process.exit(0)
      }),
    )
  }
}

if (process.platform === 'linux') {
  // Whether this process catches SIGCHLD.
  const catchesSigchld = () => {
    const caught = /^SigCgt:\s*([0-9a-f]+)$/m.exec(readFileSync('/proc/self/status', 'utf8'))
    return caught !== null && ((BigInt(`0x${caught[1]}`) >> BigInt(SIGCHLD - 1)) & 1n) === 1n
  }
  // Runs check after a child process exits, when libuv has stopped its
  // SIGCHLD watcher.
  const afterChildExit = (check) => spawn('true').on('exit', () => setImmediate(() => check()))
  // Without the watcher of the addon, libuv sets SIGCHLD to SIG_DFL after the
  // child exits, and an addon that installed a SIGCHLD handler once gets no
  // SIGCHLD any more.
  CHECKS['SIGCHLD stays caught after a child process exits'] = (addon) => {
    addon.keepSigchldHandler()
    afterChildExit(() => {
      if (catchesSigchld()) process.exit(0)
    })
  }
  // The main process of Vitest loads the addon too, and keeps SIG_DFL.
  CHECKS['loading the addon does not catch SIGCHLD'] = () =>
    afterChildExit(() => {
      if (!catchesSigchld()) process.exit(0)
    })
}

function describe(child) {
  if (child.error?.code === 'ETIMEDOUT') return 'did not exit in 10 seconds'
  if (child.error) return `failed to run: ${child.error.message}`
  if (child.signal) return `was killed by ${child.signal}`
  return `exited with code ${child.status}`
}

const [check] = process.argv.slice(2)
if (check !== undefined) {
  process.exitCode = 1
  CHECKS[check](createRequire(import.meta.url)(addonPath))
} else {
  let failed = 0
  for (const name of Object.keys(CHECKS)) {
    const child = spawnSync(process.execPath, [self, name], {
      encoding: 'utf8',
      env: { ...process.env, UV_THREADPOOL_SIZE: '1' },
      timeout: 10_000,
      killSignal: 'SIGKILL',
    })
    if (!child.error && child.status === 0) {
      console.log(`ok: ${name}`)
      continue
    }
    failed++
    console.error(`failed: ${name}: the child process ${describe(child)}\n${child.stdout}${child.stderr}`)
  }
  process.exitCode = failed > 0 ? 1 : 0
}
