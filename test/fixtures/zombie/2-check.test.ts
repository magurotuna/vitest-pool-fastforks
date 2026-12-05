import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { expect, test } from "vitest"

test.skipIf(process.platform === "win32")("the child of the earlier file is not a zombie", async () => {
  await delay(2000)
  const pid = readFileSync(new URL(`./pid-${process.env.POOL}`, import.meta.url), "utf8")
  let stat = ""
  try {
    stat = execFileSync("ps", ["-o", "stat=", "-p", pid], { encoding: "utf8" }).trim()
  } catch {
    // ps exits with 1 if the process is gone.
  }
  expect(stat).toBe("")
})
