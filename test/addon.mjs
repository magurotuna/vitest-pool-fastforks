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
import { getHeapStatistics, isStringOneByteRepresentation, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { Worker } from 'node:worker_threads'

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
  'externalString() decodes UTF-8 like TextDecoder and externalizes strings'(addon) {
    const decoder = new TextDecoder()
    const checkBuffer = (buf) => {
      const actual = addon.externalString(buf)
      const expected = decoder.decode(buf)
      if (actual !== expected) {
        console.error('mismatch for bytes:', Buffer.from(buf.buffer ?? buf, buf.byteOffset ?? 0, buf.byteLength))
        process.exit(1)
      }
    }

    // All 256 Latin-1 code points encoded as UTF-8, plus BMP, astral, BOM, and
    // ill-formed UTF-8 sequences (lone continuations, overlongs, truncated
    // multi-byte sequences, unpaired UTF-8 surrogates, and > U+10FFFF).
    let allLatin1 = ''
    for (let cp = 0; cp <= 0xff; cp++) allLatin1 += String.fromCharCode(cp)
    const cases = [
      Buffer.alloc(0),
      Buffer.from('export const value = 1234567890\n'),
      Buffer.from('Latin-1: café © £ ÿ \u0080 \u00bf \u00c0 \u00ff \u00a0'),
      Buffer.from(allLatin1, 'utf8'),
      Buffer.from('BMP: \u0100 \u07ff \u0800 日本語 — ✓ ☃ \ud7ff \ue000 \ufffd \uffff'),
      Buffer.from('Astral: 😀 🚀🎉 𝕏 𐍈 \u{10000} \u{3ffff} \u{40000} \u{100000} \u{10ffff}'),
      Buffer.from('Latin-1 then BMP/astral: café © — 日本語 😀'),
      Buffer.from('\ufeff'),
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('\ufeff#!/usr/bin/env node\nexport const value = 1\n'),
      Buffer.from('\ufeffLatin-1 after BOM: café © \u00ff'),
      Buffer.from('\ufeff日本語 — 🚀\n'),
      Buffer.from('\ufeff\ufeffexport const value = 1\n'),
      Buffer.from('middle \ufeff BOM stays'),
      Buffer.from([0xef]),
      Buffer.from([0xef, 0xbb]),
      Buffer.from([0xef, 0xbb, 0x41]),
      Buffer.from([0x80]),
      Buffer.from([0xbf]),
      Buffer.from([0xc0, 0x80]),
      Buffer.from([0xc0, 0xaf]),
      Buffer.from([0xc1, 0xbf]),
      Buffer.from([0xc2]),
      Buffer.from([0xc2, 0x41]),
      Buffer.from([0xe0, 0x80, 0x80]),
      Buffer.from([0xe0, 0x9f, 0xbf]),
      Buffer.from([0xed, 0xa0, 0x80]),
      Buffer.from([0xed, 0xaf, 0xbf]),
      Buffer.from([0xed, 0xb0, 0x80]),
      Buffer.from([0xed, 0xbf, 0xbf]),
      Buffer.from([0xed, 0xa0, 0xbd, 0xed, 0xb8, 0x80]),
      Buffer.from([0xf0, 0x80, 0x80, 0x80]),
      Buffer.from([0xf0, 0x8f, 0xbf, 0xbf]),
      Buffer.from([0xf4, 0x90, 0x80, 0x80]),
      Buffer.from([0xf5, 0x80, 0x80, 0x80]),
      Buffer.from([0xf8, 0x88, 0x80, 0x80, 0x80]),
      Buffer.from([0xfe]),
      Buffer.from([0xff]),
      Buffer.from([0xe2, 0x82]),
      Buffer.from([0xe2, 0x82, 0x41]),
      Buffer.from([0xe2, 0x82, 0xc3, 0xa9]),
      Buffer.from([0xf0, 0x9f, 0x9a]),
      Buffer.from([0xf0, 0x9f, 0x98, 0x41]),
      Buffer.from([0xf0, 0x9f, 0x41]),
      // Latin-1 prefix followed immediately by invalid UTF-8.
      Buffer.concat([Buffer.from('café © '), Buffer.from([0xed, 0xa0, 0x80, 0xc0, 0xaf, 0xf0, 0x9f, 0x41])]),
    ]
    for (const buf of cases) checkBuffer(buf)

    // Unaligned offsets and lengths across 64-bit word boundaries.
    const sample = Buffer.from('\ufeff0123456789abcdef©é\u00ff—日本語😀end')
    for (let pad = 0; pad < 16; pad++) {
      const aligned = Buffer.alloc(pad + sample.length + 8, 0x78)
      sample.copy(aligned, pad)
      checkBuffer(aligned.subarray(pad, pad + sample.length))
    }
    for (let len = 0; len <= 65; len++) {
      checkBuffer(Buffer.alloc(len, 0x61))
    }

    // Every 1-byte and 2-byte sequence (256 + 65,536 inputs).
    const one = new Uint8Array(1)
    for (let a = 0; a < 256; a++) {
      one[0] = a
      checkBuffer(one)
    }
    const two = new Uint8Array(2)
    for (let a = 0; a < 256; a++) {
      two[0] = a
      for (let b = 0; b < 256; b++) {
        two[1] = b
        checkBuffer(two)
      }
    }

    // Views, ArrayBuffer, SharedArrayBuffer (including views and BOM), and detached buffers.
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
    if (addon.externalString(ab) !== 'abc') process.exit(1)
    const bomAb = new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63]).buffer
    if (addon.externalString(bomAb) !== 'abc') process.exit(1)
    for (const text of ['ok', '\ufeffok', 'café © \u00ff', '— 😀 日本語']) {
      const encoded = Buffer.from(text)
      const sab = new SharedArrayBuffer(encoded.length + 4)
      new Uint8Array(sab, 2, encoded.length).set(encoded)
      const sabView = new Uint8Array(sab, 2, encoded.length)
      if (addon.externalString(sabView) !== decoder.decode(encoded)) process.exit(1)
      const exactSab = new SharedArrayBuffer(encoded.length)
      new Uint8Array(exactSab).set(encoded)
      if (addon.externalString(exactSab) !== decoder.decode(encoded)) process.exit(1)
    }
    const detached = new ArrayBuffer(4)
    const detachedView = new Uint8Array(detached)
    structuredClone(detached, { transfer: [detached] })
    if (addon.externalString(detached) !== '') process.exit(1)
    if (addon.externalString(detachedView) !== '') process.exit(1)

    // JavaScript string inputs (one-byte, two-byte, cons, sliced, BOM, lone surrogates).
    const stringCases = [
      ['', true],
      ['kept', true],
      ['café © \u00ff', true],
      ['— 日本語 😀', false],
      ['\ufeffkept', false],
      ['lone surrogates: \ud800 \udbff \udc00 \udfff', false],
      [`${'ascii-prefix-'.repeat(40)}café-\u00ff`, true],
      [`${'two-byte-'.repeat(40)}—-😀`, false],
      [`xxxx${'café-©-'.repeat(50)}yyyy`.slice(4, -4), true],
      [`xxxx${'日本語-😀-'.repeat(50)}yyyy`.slice(4, -4), false],
      // Two-byte-backed SlicedString whose remaining characters are all Latin-1.
      [`—${'café-©-\u00ff-'.repeat(50)}`.slice(1), true],
    ]
    for (const [s, oneByte] of stringCases) {
      const ext = addon.externalString(s)
      if (ext !== s) process.exit(1)
      if (isStringOneByteRepresentation(ext) !== oneByte) process.exit(1)
      // Passing an already-external string returns it as-is.
      if (addon.externalString(ext) !== s) process.exit(1)
    }
    if (addon.externalString(null) !== undefined) process.exit(1)
    if (addon.externalString(undefined) !== undefined) process.exit(1)
    if (addon.externalString(42) !== undefined) process.exit(1)
    if (addon.externalString({}) !== undefined) process.exit(1)

    // Fuzz mixed ASCII runs, Latin-1, BMP, astral, BOM, and random corrupt bytes.
    let seed = 0x9e3779b9
    const nextRand = () => {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      return seed >>> 0
    }
    const fragments = [
      [0xef, 0xbb, 0xbf],
      [0x65, 0x78, 0x70, 0x6f, 0x72, 0x74, 0x20, 0x63, 0x6f, 0x6e, 0x73, 0x74, 0x20],
      [0xc2, 0xa9],
      [0xc3, 0xa9],
      [0xc3, 0xbf],
      [0xc4, 0x80],
      [0xe2, 0x80, 0x94],
      [0xe6, 0x97, 0xa5],
      [0xf0, 0x9f, 0x98, 0x80],
      [0xed, 0xa0, 0x80],
      [0xc0, 0xaf],
      [0xe0, 0x80, 0x80],
      [0xf4, 0x90, 0x80, 0x80],
      [0xe2, 0x82],
      [0xf0, 0x9f, 0x98],
    ]
    for (let i = 0; i < 3000; i++) {
      const out = []
      const parts = nextRand() % 18
      for (let p = 0; p < parts; p++) {
        const pick = nextRand() % (fragments.length + 4)
        if (pick < fragments.length) out.push(...fragments[pick])
        else out.push(nextRand() & 0xff)
      }
      checkBuffer(Uint8Array.from(out))
    }

    // Concurrent SharedArrayBuffer writes: another thread flips bytes between
    // 0x61 ('a') and 0xff (invalid UTF-8 -> U+FFFD). A TOCTOU race between an
    // ASCII check and a copy would leak raw 0xff into a one-byte string as
    // U+00FF ('ÿ').
    const raceSab = new SharedArrayBuffer(256)
    new Uint8Array(raceSab).fill(0x61)
    const ticksSab = new SharedArrayBuffer(4)
    const ticks = new Int32Array(ticksSab)
    const mutator = new Worker(
      `const { parentPort, workerData } = require('node:worker_threads')
       const arr = new Uint8Array(workerData.raceSab)
       const ticks = new Int32Array(workerData.ticksSab)
       arr.fill(0xff)
       Atomics.add(ticks, 0, 1)
       parentPort.postMessage('ready')
       for (;;) {
         arr.fill(0x61)
         arr.fill(0xff)
         Atomics.add(ticks, 0, 1)
       }`,
      { eval: true, workerData: { raceSab, ticksSab } },
    )
    const raceView = new Uint8Array(raceSab, 3, 250)
    mutator.once('message', () => {
      const startTicks = Atomics.load(ticks, 0)
      for (let i = 0; i < 2000 || Atomics.load(ticks, 0) === startTicks; i++) {
        const s1 = addon.externalString(raceSab)
        const s2 = addon.externalString(raceView)
        if (s1.length !== 256 || !/^[a\ufffd]*$/.test(s1)) process.exit(1)
        if (s2.length !== 250 || !/^[a\ufffd]*$/.test(s2)) process.exit(1)
      }
      void mutator.terminate().then(() => process.exit(0))
    })
  },
  'externalString() keeps buffers and strings outside the V8 heap'(addon) {
    // Collect startup garbage first, and keep all inputs alive so that no
    // ArrayBuffer is collected during the external_memory measurements.
    setFlagsFromString('--expose-gc')
    const gc = runInNewContext('gc')
    setFlagsFromString('--no-expose-gc')
    const count = 2 * 1024 * 1024
    const asciiBuf = Buffer.alloc(count, 0x61)
    const bomAsciiBuf = Buffer.alloc(count + 3, 0x61)
    bomAsciiBuf[0] = 0xef
    bomAsciiBuf[1] = 0xbb
    bomAsciiBuf[2] = 0xbf
    const latin1Buf = Buffer.alloc(count * 2, 'é', 'utf8')
    const twoByteBuf = Buffer.alloc(count * 3, '—', 'utf8')
    const oneByteStr = `${'a'.repeat(count - 1)}é`
    const slicedLatin1FromTwoByteStr = `—${'a'.repeat(count - 1)}é`.slice(1)
    const twoByteStr = `${'a'.repeat(count - 1)}—`
    const inputs = [
      [asciiBuf, 'a', 'a', true],
      [bomAsciiBuf, 'a', 'a', true],
      [latin1Buf, 'é', 'é', true],
      [twoByteBuf, '—', '—', false],
      [oneByteStr, 'a', 'é', true],
      [slicedLatin1FromTwoByteStr, 'a', 'é', true],
      [twoByteStr, 'a', '—', false],
    ]
    globalThis.keptInputs = inputs
    const keptOutputs = []
    globalThis.keptOutputs = keptOutputs
    gc()
    gc()
    for (const [input, firstChar, lastChar, oneByte] of inputs) {
      const before = getHeapStatistics()
      const ext = addon.externalString(input)
      const after = getHeapStatistics()
      keptOutputs.push(ext)
      if (ext.length !== count || ext[0] !== firstChar || ext.at(-1) !== lastChar) process.exit(1)
      if (isStringOneByteRepresentation(ext) !== oneByte) process.exit(1)
      const usedDelta = after.used_heap_size - before.used_heap_size
      const extDelta = after.external_memory - before.external_memory
      if (usedDelta > 64 * 1024) {
        console.error(`used_heap_size grew by ${usedDelta} bytes`)
        process.exit(1)
      }
      // V8's ExternalStringTable adds ext.length to external_memory.
      if (extDelta < count) {
        console.error(`external_memory grew by ${extDelta}, expected at least ${count}`)
        process.exit(1)
      }
      // Passing an already-external string returns it unchanged without adding external memory.
      const beforeAgain = getHeapStatistics().external_memory
      if (addon.externalString(ext) !== ext) process.exit(1)
      if (getHeapStatistics().external_memory - beforeAgain !== 0) process.exit(1)
    }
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
