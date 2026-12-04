import { pool } from "../../../pool.mjs"

// Like https://vitest.dev/guide/common-errors#project-working-directory-does-not-change
export default { test: { pool: pool(), setupFiles: ["./setup.chdir.ts"] } }
