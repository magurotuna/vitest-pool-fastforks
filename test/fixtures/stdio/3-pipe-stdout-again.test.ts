import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { test } from "vitest"

// The stream of this file must not fail with EPIPE after 1-pipe-stdout.test.ts.
test("pipes a stream to process.stdout again", async () => {
  await pipeline(Readable.from(["PIPED-STDOUT-AGAIN\n"]), process.stdout)
})
