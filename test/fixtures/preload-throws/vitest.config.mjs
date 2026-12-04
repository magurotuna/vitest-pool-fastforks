import { fileURLToPath } from "node:url"
import { pool } from "../pool.mjs"

// PRELOAD=import loads setup.mjs with --import. PRELOAD=listener loads
// setup-listener.cjs with --require. The default loads setup.cjs with
// --require.
const execArgv =
  process.env.PRELOAD === "import"
    ? ["--import", new URL("./setup.mjs", import.meta.url).href]
    : [
        "--require",
        fileURLToPath(
          new URL(process.env.PRELOAD === "listener" ? "./setup-listener.cjs" : "./setup.cjs", import.meta.url),
        ),
      ]

export default { test: { pool: pool(), execArgv } }
