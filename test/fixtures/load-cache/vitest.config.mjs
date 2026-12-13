import { fileURLToPath } from "node:url"
import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in the order of their names. One child process runs
// 2-cached.test.ts after 1-populate.test.ts.
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default {
  test: {
    pool: pool(),
    maxWorkers: 1,
    sequence: { sequencer: ByName },
    execArgv: ["--require", fileURLToPath(new URL("./preload-hooks.cjs", import.meta.url))],
  },
}
