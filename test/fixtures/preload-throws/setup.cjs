// Throws in every fork. With fastforks, the child process loads this file
// first, with VITEST_POOL_FASTFORKS_HOST set, so the file throws only in the
// Environment of each test file.
if (!process.env.VITEST_POOL_FASTFORKS_HOST) throw new Error("PRELOAD-THROWS: a --require module throws")
