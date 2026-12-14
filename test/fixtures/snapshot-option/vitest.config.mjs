import { BaseSequencer } from "vitest/node"
import { pool } from "../pool.mjs"

// Run the files in a fixed order, one after another (one worker).
class Ordered extends BaseSequencer {
  async sort(files) {
    const sign = process.env.REVERSE === "1" ? -1 : 1
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -sign : sign))
  }
}

const projects = [
  {
    extends: true,
    test: { name: "snapshot", pool: pool({ snapshot: true }), include: ["1-snapshot-*.test.ts"] },
  },
  {
    extends: true,
    test: { name: "no-snapshot", pool: pool({ snapshot: false }), include: ["2-no-snapshot-*.test.ts"] },
  },
]
if (process.env.REVERSE === "1") projects.reverse()

// The projects differ only in the snapshot option. A worker thread with a
// 6 MiB old-generation limit runs out of memory in a child process that
// started from the startup snapshot, and neither project must reuse the
// child process of the other.
export default {
  test: {
    sequence: { sequencer: Ordered },
    projects,
  },
}
