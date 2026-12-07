# Contributing

For the development setup and the commands, see [Development](README.md#development) in the README.

## Benchmark

The numbers in [Results](README.md#results) come from `bench/`. It needs a Debian machine with 16 CPUs, 32 GiB of memory, and 100 GB of disk, with nothing else running. Everything goes to `/data/fastforks` (set `BENCH` to change it).

1. Clone this repository on the machine, and check out the commit to measure.
2. Run `bash bench/setup.sh`. It installs Node.js, builds this package, and sets up each project at a fixed commit.
3. Run `bash bench/bench.sh`. It takes about 6 hours, and writes `/data/fastforks/raw/<time>/results.json`. It prints a warning if a file fails with only one pool. Check each warning before you use the numbers.
4. On your computer, copy `results.json` to `docs/results.json` in a checkout of this repository. Then run `npm ci`, `npx vp fmt docs/results.json`, and `node scripts/results-chart.ts`. The script writes the chart and the numbers in the Results section.

## Releases

1. Open a pull request that sets the version in `package.json` and `package-lock.json`. The body of the pull request becomes the release note, so write it for users.
2. Merge the pull request. `release.yml` creates the tag, and `prebuild.yml` builds and tests the package on each platform and stages the version on npm.
3. Approve the `publish` job on GitHub, and then approve the staged version on npmjs.com with 2FA.
4. Publish the draft GitHub Release that the `release` job created.

A `v*` tag cannot be deleted. If the release run fails because of a bug, fix the bug and release the next version. If the tag exists but no `prebuild.yml` run started, run `gh workflow run prebuild.yml --ref v<version> -f platforms=all`.
