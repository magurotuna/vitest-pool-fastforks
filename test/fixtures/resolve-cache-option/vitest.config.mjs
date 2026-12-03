import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in the order of their names, one after another (one worker).
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

// The projects differ only in the resolveCache option. So the files of
// "uncached" must not run in the child process of "cached", which has the
// result of 1-cached.test.ts in its resolve cache.
export default {
  test: {
    sequence: { sequencer: ByName },
    projects: [
      { extends: true, test: { name: "cached", pool: pool(), include: ["1-cached.test.ts"] } },
      {
        extends: true,
        test: { name: "uncached", pool: pool({ resolveCache: false }), include: ["*-uncached*.test.ts"] },
      },
    ],
  },
}
