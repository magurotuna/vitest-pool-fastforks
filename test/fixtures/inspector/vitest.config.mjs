import { pool } from "../pool.mjs"

export default {
  test: {
    pool: pool({ inspector: true }),
    execArgv: process.env.FREEZE_FLAGS ? ["--freeze-flags-after-init"] : [],
  },
}
