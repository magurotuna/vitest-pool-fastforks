import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in the order of their names. test/run.mjs runs this fixture
// with --maxWorkers=1, so one child process runs the files one after another.
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default {
  test: {
    pool: pool(),
    sequence: { sequencer: ByName },
    coverage: { include: ["src/**"], reporter: ["json"] },
  },
}
