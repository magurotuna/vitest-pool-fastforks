import { fileURLToPath } from "node:url"
import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in the order of their names. test/run.mjs runs this fixture
// with --maxWorkers=1, so one child process runs 3-original-source.test.ts
// after 2-change-source.test.ts.
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default {
  test: {
    pool: pool(),
    sequence: { sequencer: ByName },
    execArgv: ["--require", fileURLToPath(new URL("./facade.cjs", import.meta.url))],
  },
}
