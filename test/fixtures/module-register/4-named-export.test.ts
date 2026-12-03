// facade.cjs makes the ES module of node:module before the code of the pool
// runs in this test file. Its named export must change with module.register.
import Module, { register } from "node:module"
import { expect, test } from "vitest"

test("the named export register is module.register", () => {
  expect(register).toBe(Module.register)
  expect(register.name).toBe("register")
  expect(register.length).toBe(1)
})
