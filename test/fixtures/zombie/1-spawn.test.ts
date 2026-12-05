import { spawn } from "node:child_process"
import { writeFileSync } from "node:fs"
import { test } from "vitest"

// The child exits after this file ends.
test.skipIf(process.platform === "win32")("start a child process that outlives the file", () => {
  const child = spawn("sleep", ["1"], { stdio: "ignore" })
  writeFileSync(new URL(`./pid-${process.env.POOL}`, import.meta.url), String(child.pid))
})
