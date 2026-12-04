// A child process of a test runs this file. Each test file covers one branch.
if (process.argv[2] === "first") {
  console.log("first")
} else {
  console.log("second")
}
