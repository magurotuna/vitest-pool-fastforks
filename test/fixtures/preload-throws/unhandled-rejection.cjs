// Registers an 'unhandledRejection' listener before the --import modules run.
if (!process.env.VITEST_POOL_FASTFORKS_HOST) {
  process.on("unhandledRejection", () => {})
}
