import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in the order of their names, so that node-modules-next.test.ts
// runs after node-modules-existing.test.ts in the same child process.
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default { test: { pool: pool(), sequence: { sequencer: ByName } } }
