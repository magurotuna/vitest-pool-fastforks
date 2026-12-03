// Two copies of the package "dep": one next to the importer, and one below
// another directory. All are in node_modules, so the pool caches their
// resolution.
import { createRequire } from "node:module"
import { join } from "node:path"

export const importer = createRequire(import.meta.url)("importer")
const packages = join(import.meta.dirname, "node_modules/importer/node_modules")
export const near = join(packages, "dep/index.js")
export const thing = join(packages, "dep/thing.coffee")
export const condCustom = join(packages, "cond/custom.js")
export const condDefault = join(packages, "cond/default.js")
export const otherDir = join(import.meta.dirname, "node_modules/other")
export const other = join(otherDir, "node_modules/dep/index.js")
// Written by 6-write.test.ts and 7-after-write.test.ts: a package in
// node_modules, and a directory outside node_modules.
export const written = join(import.meta.dirname, "node_modules/written")
export const generated = join(import.meta.dirname, "generated")
export const lookupPaths = [join(import.meta.dirname, "node_modules/importer"), generated, otherDir]
export const otherItem = join(otherDir, "item.js")
