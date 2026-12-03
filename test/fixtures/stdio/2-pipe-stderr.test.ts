import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { test } from "vitest"

test("pipes a stream to process.stderr", async () => {
  await pipeline(Readable.from(["PIPED-STDERR\n"]), process.stderr)
})
