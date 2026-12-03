// Two copies of the package "dep": one next to the importer, and one below
// another directory. All are in node_modules, so the pool caches their
// resolution by default.
import { createRequire } from "node:module"
import { join } from "node:path"

export const importer = createRequire(import.meta.url)("importer")
export const otherModules = join(import.meta.dirname, "node_modules/other/node_modules")
