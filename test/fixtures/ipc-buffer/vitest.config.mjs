import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default {
  test: {
    pool: pool(),
    globalSetup: ["./global-setup.ts"],
    sequence: { sequencer: ByName },
  },
}
