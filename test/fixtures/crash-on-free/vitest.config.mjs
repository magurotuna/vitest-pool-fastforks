import { fileURLToPath } from "node:url"
import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run 1-crashes-on-free.test.ts before 2-after.test.ts, so that 2-after.test.ts
// checks that the pool starts a new child process after a crash during free.
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default {
  test: {
    pool: pool(),
    sequence: { sequencer: ByName },
    execArgv: ["--require", fileURLToPath(new URL("./setup.cjs", import.meta.url))],
  },
}
