import { pool } from "../pool.mjs"

// With the V8 flag-locking and GC flags, the child process must not change
// flags at runtime with v8.setFlagsFromString(). With --no-node-snapshot,
// --process-timeout, or --inspect in NODE_OPTIONS, the pool must fall back to
// forks. Each case has its own project, so each one gets its own worker.
const cases = {
  freeze: { execArgv: ["--freeze-flags-after-init"] },
  "freeze-inspector": {
    pool: pool({ inspector: true }),
    execArgv: ["--freeze-flags-after-init"],
    env: { CHECK_INSPECTOR: "1" },
  },
  abort: { execArgv: ["--abort-on-contradictory-flags"] },
  "abort-inspector": {
    pool: pool({ inspector: true }),
    execArgv: ["--abort-on-contradictory-flags"],
    env: { CHECK_INSPECTOR: "1" },
  },
  "compilation-cache-inspector": {
    pool: pool({ inspector: true }),
    execArgv: ["--abort-on-contradictory-flags", "--compilation-cache"],
    env: { CHECK_INSPECTOR: "1" },
  },
  exit: { execArgv: ["--exit-on-contradictory-flags"] },
  "expose-gc-as": { execArgv: ["--expose-gc-as=collect"], env: { EXPOSED_AS: "collect" } },
  "no-node-snapshot": { execArgv: ["--no-node-snapshot"] },
  "no-node-snapshot-env": { env: { NODE_OPTIONS: "--no-node-snapshot" } },
  "process-timeout": { execArgv: ["--process-timeout=30s"] },
  "inspect-env": { env: { NODE_OPTIONS: "--inspect=127.0.0.1:0", CHECK_DEBUGGER: "1" } },
}

export default {
  test: {
    pool: pool(),
    projects: Object.entries(cases).map(([name, config]) => ({
      extends: true,
      test: { name, ...config },
    })),
  },
}
