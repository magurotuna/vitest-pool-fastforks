# vitest-pool-fastforks

A [Vitest](https://vitest.dev/) pool that isolates every test file like the [`forks` pool](https://vitest.dev/config/pool#forks), and runs faster.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/results-dark.svg">
  <img alt="Bar charts of the wall time with forks and with this pool, one for each project and one for a synthetic suite, with 16 CPUs and with 4 CPUs. With 16 CPUs, this pool is 1.01× slower to 2.40× faster per project. With 4 CPUs, it is 1.03× to 2.24× faster per project. On the synthetic suite of 500 test files, it is 2.74× faster with 16 CPUs and 3.49× faster with 4 CPUs. The Results section has the same numbers in a table." src="docs/results-light.svg" width="800">
</picture>

> [!WARNING]
> This pool is experimental. Use it with Vitest's `forks` pool as the reference: if a test behaves differently, please report it.

## Is this pool for you?

| Your config                                                                                                                    |  Faster?  | Why                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | :-------: | ----------------------------------------------------------------------------------------------------------------------------------- |
| The defaults: `pool: 'forks'` and `isolate: true`                                                                              |  ✅ Yes   | Vitest starts each test file in a new process. This pool makes that start faster.                                                   |
| [`isolate: false`](https://vitest.dev/config/isolate)                                                                          |   ❌ No   | Vitest does not start each test file in a new process, so there is little to make faster.                                           |
| [`pool: 'vmForks'`](https://vitest.dev/config/pool#vmforks) or [`pool: 'vmThreads'`](https://vitest.dev/config/pool#vmthreads) |   ❌ No   | These pools also do not start each test file in a new process. They can be faster than this pool.                                   |
| Coverage with the `v8` provider                                                                                                | ➖ Little | For correct coverage counts, this pool must turn off the V8 compilation cache. With coverage, this pool loses most of its speed-up. |
| Few, long test files                                                                                                           | ➖ Little | The tests themselves take most of the time.                                                                                         |

If you use `isolate: false`, `vmForks`, or `vmThreads` only for speed, try this pool: it isolates every test file like `forks`, and runs faster.

## How it works

The `forks` pool starts a new Node.js process for every test file. This pool starts fewer processes and reuses them, usually one for each worker. In a process, each test file runs in a new [Node.js environment](https://nodejs.org/api/embedding.html): a second instance of Node.js in the same process, with its own global object, module cache, `process` object, and timers. When the file ends, the pool frees the environment and resets the working directory, the environment variables, and the umask. The next file starts in a new environment.

A new environment is faster to create than a new process, and the process keeps the compiled code of Vitest and of your dependencies.

## Requirements

- Node.js `^26.11.0` (v26.11.0 or later, but less than v27). Earlier versions cannot run more than one environment in a process ([nodejs/node#65977](https://github.com/nodejs/node/pull/65977), [nodejs/node#66239](https://github.com/nodejs/node/pull/66239)). The prebuilt addons are only for Node.js 26.
- Vitest 4.0.10 or later, before 6.0.
- A prebuilt [native addon](https://nodejs.org/api/addons.html) for your platform: Linux (x64 and arm64, glibc and musl), macOS (arm64 and x64), and Windows (x64).

If one of these is missing, the pool prints a warning and uses Vitest's `forks` pool instead, so your tests still run.

## Usage

```sh
npm install --save-dev vitest-pool-fastforks
```

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config'
import { fastForks } from 'vitest-pool-fastforks'

export default defineConfig({
  test: {
    pool: fastForks(),
  },
})
```

### Projects with their own config files

If [`test.projects`](https://vitest.dev/guide/projects) lists config files, for example `projects: ['packages/*/vitest.config.ts']`, Vitest does not apply the `pool` of the root config to those projects. Set `pool: fastForks()` in each project config file. Inline projects with `extends: true` use the `pool` of the root config.

## Options

```ts
fastForks({
  fallback: 'forks',
  snapshot: true,
  memoryLimit: '10%',
  inspector: false,
  resolveCache: true,
})
```

| Option         | Default                                                                                                                                                                                        | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fallback`     | `'forks'`                                                                                                                                                                                      | What to do when this pool cannot run (see [Requirements](#requirements)). `'forks'` prints a warning and uses the `forks` pool. `'error'` throws an error.                                                                                                                                                                                                                                                                                                                       |
| `snapshot`     | `true`                                                                                                                                                                                         | Start the child processes from a [startup snapshot](https://nodejs.org/api/v8.html#startup-snapshot-api) that has the Node.js built-in modules that Vitest uses. The pool builds the snapshot on the first run (about 0.4 seconds) and keeps it in the temporary directory of the operating system.                                                                                                                                                                              |
| `memoryLimit`  | The memory of the system, or the memory limit that Node.js reports for the process (`process.constrainedMemory()`) if it is lower (half of it in watch mode), divided by the number of workers | When a child process uses more memory (RSS) than this after a test file, the pool stops it and starts a new one. Bytes (at least `1`), or a percentage of the available memory (the memory of the system, or `process.constrainedMemory()` if it is lower), such as `'10%'`. Apart from this limit, the pool also stops a child process when its JavaScript heap, with garbage that the GC did not collect yet, uses more than half of the heap limit of V8 (`heap_size_limit`). |
| `inspector`    | `false`                                                                                                                                                                                        | Create each test file's environment with a V8 inspector, so that tests can use [`node:inspector`](https://nodejs.org/api/inspector.html). Like coverage with the `v8` provider, which always turns it on, this turns off the V8 compilation cache, so the run is slower.                                                                                                                                                                                                         |
| `resolveCache` | `true`                                                                                                                                                                                         | Share the resolved modules in `node_modules` between the test files of a child process. With `false`, Node.js resolves every module, as with `forks`. In 4 projects of the [benchmark](#results) (readest, Material UI, Vuetify, and Vitest), `false` used 4 % to 21 % more CPU time. For the cases that need `false`, see [Differences from `forks`](#differences-from-forks).                                                                                                  |

To use the `forks` pool without changing the config, set the environment variable `VITEST_POOL_FASTFORKS=0`.

## Results

We ran seven open source projects and one synthetic suite with `forks` and with this pool at [commit `2ba8d98`](https://github.com/magurotuna/vitest-pool-fastforks/commit/2ba8d987dca7855358cef17c4298a5dbd1050f05). Both pools had intermittent failures in MUI X. One MUI X test (`should allow to enable throttle`) failed only with `forks`, in one of the three runs on 16 CPUs. Two tests in Vitest's own suite run only when the pool is named `forks`.

<!-- results:start -->

- Machine: a physical machine with 16 logical CPUs (AMD Ryzen 9 7940HS w/ Radeon 780M Graphics, SMT enabled) and 61 GiB of memory, NixOS 26.11.
- Software: vitest-pool-fastforks 0.1.7, Node.js v26.13.0, and Vitest 5.1.0 (MUI X: 5.0.5).
- Method: the median wall time of 3 runs, in seconds, measured on 2026-12-16.
- Conditions: "16 CPUs" uses all CPUs. "4 CPUs" limits the run to 4 CPUs (`taskset -c 0-3`), like a common CI runner. Both use Vitest's default number of workers (15 and 3), except readest, whose config sets `maxWorkers: 4`.

| Project                                                                                                        | Test files | 16 CPUs: forks → this pool | Speed-up | 4 CPUs: forks → this pool | Speed-up |
| -------------------------------------------------------------------------------------------------------------- | ---------: | -------------------------: | -------: | ------------------------: | -------: |
| [readest](https://github.com/readest/readest)                                                                  |      1,265 |               202.6 → 84.5 |    2.40× |             242.7 → 112.2 |    2.16× |
| [Vuetify](https://github.com/vuetifyjs/vuetify)                                                                |         81 |                  6.8 → 4.4 |    1.54× |                17.4 → 7.8 |    2.24× |
| [Material UI](https://github.com/mui/material-ui)                                                              |        467 |                45.4 → 30.8 |    1.47× |              118.4 → 58.2 |    2.04× |
| [Base UI](https://github.com/mui/base-ui)                                                                      |        394 |                67.0 → 49.0 |    1.37× |             180.3 → 122.9 |    1.47× |
| [MUI X](https://github.com/mui/mui-x)                                                                          |        996 |              283.5 → 204.6 |    1.39× |             646.6 → 387.1 |    1.67× |
| [Vitest](https://github.com/vitest-dev/vitest) (`test/unit`)                                                   |        217 |                  4.6 → 3.4 |    1.38× |                13.8 → 8.6 |    1.61× |
| [Instructure UI](https://github.com/instructure/instructure-ui) (Node tests)                                   |         20 |                  2.2 → 2.2 |    0.99× |                 2.2 → 2.2 |    1.03× |
| [js-test-runner-competition](https://github.com/ubugeeei-reproductions/js-test-runner-competition) (synthetic) |        500 |                 22.9 → 8.4 |    2.74× |               61.6 → 17.7 |    3.49× |

<!-- results:end -->

The speed-up is largest when a project has many small test files, because then the start of each file takes most of the time. The synthetic suite is an example: [js-test-runner-competition](https://github.com/ubugeeei-reproductions/js-test-runner-competition) (commit `fb868f3`) generates 500 test files with 10 tests each in `fixture/tests/nomock/`, and they run with [happy-dom](https://github.com/capricorn86/happy-dom).

## What stays the same as `forks`

- Each test file gets new globals, a new module graph, and a new `process` object.
- Changes to `process.env`, the working directory, and the umask do not leak into the next test file.
- `process.exit()` in a test, a crash of the process, and unhandled errors during a test file are reported the same way.
- `process.argv`, `process.execArgv`, `process.send`, and `worker_threads.isMainThread` and `threadId` have the same values.
- [`execArgv`](https://vitest.dev/config/execargv) (including `--require` and `--import`), `env`, and the other per-project options.
- Watch mode, and [coverage](https://vitest.dev/guide/coverage) with the `v8` and `istanbul` providers (the same coverage data).

## Differences from `forks`

- Test files that run in the same child process see the same `process.pid`.
- Modules that you load with `--require` or `--import` in `execArgv` also run once when a child process starts, before its first test file.
- A `--require` or `--import` module, in `execArgv` or in `NODE_OPTIONS`, must not read `process.stdin`, for example with `process.stdin.resume()` or a `readline` interface. On Linux and macOS, the module then reads stdin from the start of the child process, so the environment of a test file cannot open stdin (`open EEXIST`), and no test file starts. To read stdin, do it in a [setup file](https://vitest.dev/config/setupfiles).
- `--cpu-prof` and `--heap-prof` write one profile per child process, not one per test file.
- On Linux and macOS, if a process that a test file started with `node:child_process` still runs after the file ends, the pool stops the child process that ran the file, so that the process does not stay a zombie after it exits. A process that a worker thread starts can still stay a zombie until the child process of the pool exits.
- The test files in a child process share its memory, its garbage collection, `process.uptime()`, and the V8 flags that a test sets with `v8.setFlagsFromString()`. After a test file, the child process runs a full garbage collection if coverage uses a provider other than `istanbul`, or if its JavaScript heap and external memory grew by 128 MiB since its start or its last full garbage collection.
- Timing can differ from `forks`. A garbage collection can come at another point in a test file. A child process keeps the compiled code of earlier test files, so it can hold more than 16 MiB of executable memory. V8 can then compile new regular expressions with fewer optimizations, and a long match can take several times longer. A test that waits a fixed time or compares two timings can fail with this pool. Make such a test wait for the result, or run it in a separate [project](https://vitest.dev/guide/projects) with `pool: 'forks'`.
- The `exit` and `beforeExit` listeners of a test file do not run. With `forks`, they run only if the process ends before Vitest stops it. So an error in such a listener can fail some runs with `forks`, but no run with this pool. For cleanup, use `afterAll`.
- A timer that a test file leaves behind can throw an error after the file ends. Vitest reports the error only until it stops listening to the file. Both pools can miss these errors, and this pool can miss more of them than `forks`. To find these timers, run Vitest 4.1 or later with `--detectAsyncLeaks`.
- On Linux and macOS, a test file that ends `process.stdout` or `process.stderr` behaves differently from `forks` in that file. With `forks`, later writes to the stream fail with `EPIPE`, and so does the empty write that Vitest 5 makes after each file. With this pool, a write after the stream finishes works, and a second `pipeline()` to the stream waits until the test times out. If a process that a test starts with `stdio: 'inherit'` ends its stdout or stderr, the later test files in the same child process of the pool get `write EPIPE` errors.
- A worker thread needs more memory to start. Node.js creates each worker thread of a child process from the [startup snapshot](#options) of the pool, which needs more heap than the built-in snapshot of Node.js. On Node.js 26.13, a worker thread with `resourceLimits.maxOldGenerationSizeMb` of 4 or less aborts the child process with `Fatal JavaScript out of memory`, and Vitest reports `Worker exited unexpectedly` (with `forks`, this happens with 2 or less). With a limit from 5 to about 8, the worker thread stops with `ERR_WORKER_OUT_OF_MEMORY`, and with `forks`, it runs. If a test starts worker threads with such limits, set `snapshot: false`, or run the test file in a separate [project](https://vitest.dev/guide/projects) with `pool: 'forks'`.
- The pool caches the modules in `node_modules` for all test files in a child process, so later test files do not read them again. It caches only files that did not change after Vitest started. In each new run, the pool checks each cached file on its first load and reads the file again if it changed on disk. A test file can still get an old version of a file in these cases:
  - The file changes during a run, and a later test file in the same child process loads it.
  - The file system's clock is more than 2 seconds behind the system clock.
  - Test files see different file systems at one path, for example with a virtual file system.
- The pool also caches which file a `require()` call or an `import` statement in `node_modules` resolves to, for all test files in a child process. It does not use this cache for `require.resolve()`, or for a `require()` call while a test replaces `Module._resolveFilename()`. A test file can then get the file that an earlier test file resolved, in these cases:
  - A test changes `module.paths` of a module in `node_modules`, adds an extension to `require.extensions`, or replaces another function of `Module` that the resolution uses, such as `Module._findPath()`.
  - A test replaces `Module._resolveFilename()`, and an `import` statement in `node_modules` imports a CommonJS file that the replacement redirects.
  - A test adds, moves, or changes a package in `node_modules`, for example its `package.json` file.
  - A module that you load with `--require` or `--import` replaces `Module._resolveFilename()`, and its results change during a run.

  If a test does one of these, set `resolveCache: false`, or run the test file in a separate [project](https://vitest.dev/guide/projects) with `pool: 'forks'`.

- If a test file calls `module.register()`, the pool removes its module hooks for the rest of that file, so the file loads modules as with `forks`, without the caches above. With `--import tsx` and tsx before 4.21.1, tsx calls `module.register()` in each test file, so each file loses the caches after tsx starts. The pool keeps its hooks if a `--require` module calls `module.register()`, or if you use `--experimental-loader`. In that case, Node.js 26.13 does not strip the types of a `.ts` file that a `module.register()` resolve hook gives the format `commonjs` ([nodejs/node#66998](https://github.com/nodejs/node/issues/66998)). If such a file fails to load with a `SyntaxError`, set `resolveCache: false`.
- Each test file's environment tracks the file descriptors that `fs.open()` and `fs.openSync()` open, and closes them when the file ends, like a worker thread. If code calls `fs.close()` or `fs.closeSync()` on a descriptor that the file did not open this way (for example, an invalid or already-closed descriptor), Node.js prints `Warning: File descriptor ... closed but not opened in unmanaged mode`. If code opens a descriptor with `fs.open()` or `fs.openSync()` and another API closes it without `fs.close()` (for example, `new net.Socket({ fd })` or `tty`), Node.js closes that descriptor number again when the file ends, which can close another descriptor if the process reused the number. Worker threads inherit this tracking, so `trackUnmanagedFds: false` on `new Worker()` has no effect.

## Limitations

- **Debugging** (`--inspect`, `--inspect-brk`, `--inspect-wait`, or VS Code Auto Attach) uses a new process for each test file, like `forks`, because an environment has no debugger connection.
- **`--no-node-snapshot` and `--process-timeout`** also use a new process for each test file, like `forks`: an environment starts from the built-in snapshot of Node.js, and `--process-timeout` counts from the start of a process.
- **Native addons** can fail, because a child process runs more than one test file and frees the environment of each file. The `forks` pool starts a new process for each file, so it does not have these problems.
  - An addon that does not support more than one context in a process (an addon that uses `NODE_MODULE()` instead of [`NODE_MODULE_INIT()`](https://nodejs.org/api/addons.html#context-aware-addons)) loads only once in a child process, because Node.js does not unload an addon when an environment ends. A later test file that loads the addon fails with `Module did not self-register` ([node-java](https://github.com/joeferner/node-java) 0.19.0). The pool adds the cause to this error.
  - An addon that does not clean up when its Node.js environment ends, as the [Node.js documentation](https://nodejs.org/api/addons.html#worker-support) describes, can cause a memory leak or a crash. The child process can keep the memory of each earlier test file (`re2` 1.27.0 and 1.27.1; 1.27.2 fixes this), or crash in a later test file (`isolated-vm` 7.0.1).
  - On Linux, an addon that replaces the SIGCHLD handler and does not call the earlier one stops the `exit` events of `node:child_process` in the child process of the pool.
  - An addon that keeps a reference to a JavaScript value in a `static` or `thread_local` variable (for example, a `static Napi::FunctionReference`) can corrupt memory when a later test file in the same child process loads it (`node-av` 6.0.0 and 7.1.0). The child process then crashes during a test file or after it. This can happen even if the addon works with `worker_threads`: the environments of a child process run one after another on the same thread.
  - An addon built with [napi-rs](https://napi.rs) (the `napi` crate before 3.16.2) can keep state for each thread, so a test file can get the state of an earlier file and fail or crash (`@rspack/core` 2.3.1 with `napi` 3.10.5 crashes, and the rolldown binding of Vite+ 1.7.0 with `napi` 3.14.2 fails with `Failed to unwrap exclusive reference`). `napi` 3.16.2 and later keep this state for each Node.js environment ([napi-rs#3689](https://github.com/napi-rs/napi-rs/pull/3689)), but they are not tested with this pool yet.
  - An addon that uses C++ exceptions of node-addon-api, and does not define `NODE_API_SWALLOW_UNTHROWABLE_EXCEPTIONS`, can abort the child process when its async work ends while the pool frees the environment of a test file (`bcrypt` 6.0.0, if a test file does not wait for a hash). The output has `terminate called after throwing an instance of 'Napi::Error'`. The results of the file are not lost. To avoid the abort, wait for the async work in the test that starts it.
  - An addon that passes file descriptors between C++ and `node:fs` behaves like one in `worker_threads` (see [Differences from `forks`](#differences-from-forks)). If the addon opens a descriptor in C++ and JavaScript closes it with `fs.close()` or `fs.closeSync()`, Node.js prints the unmanaged-descriptor warning. If JavaScript opens a descriptor with `fs.open()` or `fs.openSync()` and the addon closes it in C++, Node.js closes that descriptor number again when the file ends. A descriptor that an addon opens in C++ and leaves open is not tracked, so it stays open in the child process.
  - If an addon causes one of these problems, run the test files that use it in a separate [project](https://vitest.dev/guide/projects) with `pool: 'forks'`. For a memory leak, a lower `memoryLimit` also helps.

## Troubleshooting

- **The pool prints `Using the "forks" pool instead`.** The message tells you which requirement is missing. Use `fallback: 'error'` to make it an error, for example in CI.
- **A test that uses `node:inspector` fails.** The error is `This Environment was initialized without a V8::Inspector`, or a library catches that error and returns an empty result. Set `inspector: true`. The inspector then also reports the scripts of the earlier test files in the child process.
- **Every test file fails with `Failed to start fastforks worker`, and the output has `Some options passed to require() aren't supported by PnP yet (conditions)`.** Yarn before 4.11.0 (Yarn 3 too) does not work with the pool in Plug'n'Play mode, and `fallback: 'forks'` does not apply to this error. Update Yarn to 4.11.0 or later, or set `nodeLinker: node-modules` in the `.yarnrc.yml` file. To run the tests with `forks`, set `VITEST_POOL_FASTFORKS=0`, or run `vitest --pool=forks` if you set `fallback: 'error'`.
- **A test fails only with this pool.** Run it with the `forks` pool (`VITEST_POOL_FASTFORKS=0`) to confirm. Then run the whole project with `resolveCache: false`. An earlier test file in the same child process can cause the failure, so a run of only the failing file can pass. If the test passes with `resolveCache: false`, see the resolve cache in [Differences from `forks`](#differences-from-forks). If it still fails, report it with the test and the error.
- **`A child process exited ... Starting the file in a new child process.`** A child process stopped before a test file started (for example, it crashed because of an earlier file). The pool runs the file in a new child process, so the result is not lost.
- **`A child process exited ... when the pool freed the environment of ...`** A child process stopped after a test file finished, during the cleanup of its environment. That file or an earlier test file in the same child process may have caused the crash, for example through a native addon. The results of the file are already reported, and later files run in a new child process. See the native addons item in [Limitations](#limitations).
- **A test file fails with `Worker exited unexpectedly`, but passes with `forks`.** An earlier test file in the same child process may have caused the crash, for example through a native addon. See the native addons item in [Limitations](#limitations).

## Development

To build, test, benchmark, or release this package, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
