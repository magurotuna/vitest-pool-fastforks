import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { test } from "vitest"

// pipeline() ends process.stdout when the source ends.
test("pipes a stream to process.stdout", async () => {
  await pipeline(Readable.from(["PIPED-STDOUT\n"]), process.stdout)
})
