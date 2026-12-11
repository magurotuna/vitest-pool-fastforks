// Loaded with --require in the host process and in every Environment. When a
// test file left a marker with this host pid, exit when the host frees that
// Environment, for example when async work of a native addon aborts in cleanup.
const fs = require("node:fs")
const marker = require("node:path").join(__dirname, ".crash-on-free")
if (process.env.POOL === "fastforks" && process.env.VITEST_POOL_FASTFORKS_HOST) {
  process.on("message", (m) => {
    if (m && m.__fastforks_ctl === "free" && fs.existsSync(marker)) {
      if (fs.readFileSync(marker, "utf8") === String(process.pid)) {
        fs.rmSync(marker)
        // Not process.kill(): Windows ignores SIGABRT.
        setImmediate(() => process.reallyExit(134))
      }
    }
  })
}
