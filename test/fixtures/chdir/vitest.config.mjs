import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in the order of their names. test/run.mjs runs this fixture
// with --maxWorkers=1, so one child process runs 2-after-chdir.test.ts after
// 1-chdir.test.ts.
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default { test: { pool: pool(), sequence: { sequencer: ByName } } }
