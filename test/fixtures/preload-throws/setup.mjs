// Like setup.cjs, for --import.
if (!process.env.VITEST_POOL_FASTFORKS_HOST) throw new Error("PRELOAD-THROWS: an --import module throws")
