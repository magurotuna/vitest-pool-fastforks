import { BaseSequencer } from "vitest/node"

// Run the files in the order of their names, so lib3 runs last. test/run.mjs
// runs this fixture with --maxWorkers=1.
class ByName extends BaseSequencer {
  async sort(files) {
    return [...files].sort((a, b) => (a.moduleId < b.moduleId ? -1 : 1))
  }
}

export default { test: { projects: ["packages/*"], sequence: { sequencer: ByName } } }
