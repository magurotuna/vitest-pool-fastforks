import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in the order of their names. test/run.mjs runs this fixture
// with --maxWorkers=1, so one child process runs the files one after another.
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

// test/run.mjs starts Vitest with TZ=UTC. With TZ_FROM_CONFIG=1, the env option
// sets TZ for the files in config/.
const fromConfig = process.env.TZ_FROM_CONFIG === "1"
// The umask of the main process, for 2-after.test.ts.
const umask = process.umask(0o022)
process.umask(umask)
process.env.MAIN_UMASK = umask.toString(8)

export default {
  test: {
    pool: pool(),
    sequence: { sequencer: ByName },
    include: [fromConfig ? "config/*.test.ts" : "*.test.ts"],
    env: fromConfig ? { TZ: "America/New_York" } : {},
  },
}
