// Like setup.cjs, but an 'uncaughtException' listener handles the error.
if (!process.env.VITEST_POOL_FASTFORKS_HOST) {
  process.on("uncaughtException", () => {})
  throw new Error("PRELOAD-THROWS: a --require module throws")
}
