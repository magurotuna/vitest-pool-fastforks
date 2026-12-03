import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in the order of their names, so that 2-after-replace.test.ts
// runs after 1-replace.test.ts, in the same child process (one worker).
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default { test: { pool: pool(), sequence: { sequencer: ByName } } }
