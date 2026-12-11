import { getHeapStatistics } from "node:v8"
import { expect, test } from "vitest"
import { val } from "./src/val"

// Each file keeps about 32 MiB on globalThis until the Environment is freed,
// below the 128 MiB GC threshold. With V8 coverage, the child process runs a
// GC after each free anyway, so every file starts with a small heap.
test("file 1 starts with a small heap during V8 coverage", () => {
  expect(val).toBe(1)
  expect(getHeapStatistics().used_heap_size).toBeLessThan(64 * 1024 * 1024)
  const kept: number[][] = []
  for (let i = 0; i < 16; i++) kept.push(new Array(262_144).fill(i))
  ;(globalThis as Record<string, unknown>).kept = kept
})
