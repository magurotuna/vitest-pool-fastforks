// 2-change-source.test.ts ran in this child process before this file.
import { load } from "native-import"
import { expect, test } from "vitest"

test("a later test file gets the module without the hook of an earlier file", async () => {
  expect((await load("changed")).default).toBe("original")
})
