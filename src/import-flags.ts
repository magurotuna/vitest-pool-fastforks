// Node.js loads the --import modules only before a main entry point, and the
// embedder's main script of an Environment is not one. Load them like
// Node.js does: in order, resolved from the current working directory.
import { pathToFileURL } from 'node:url'
import { splitNodeOptions } from './node-options.ts'

// Node.js command-line options that take a separate value argument when given without '='.
const TAKES_VALUE = new Set([
  '--allow-fs-read',
  '--allow-fs-write',
  '--bench-isolation',
  '--bench-name-pattern',
  '--bench-reporter',
  '--bench-reporter-destination',
  '--bench-samples',
  '--bench-warmup',
  '--build-sea',
  '--build-snapshot-config',
  '--conditions',
  '-C',
  '--cpu-prof-dir',
  '--cpu-prof-interval',
  '--cpu-prof-name',
  '--debug-port',
  '--diagnostic-dir',
  '--disable-proto',
  '--disable-warning',
  '--dns-result-order',
  '--env-file',
  '--env-file-if-exists',
  '--eval',
  '-e',
  '-pe',
  '--experimental-loader',
  '--experimental-package-map',
  '--experimental-sea-config',
  '--experimental-test-isolation',
  '--experimental-test-tag-filter',
  '--heap-prof-dir',
  '--heap-prof-interval',
  '--heap-prof-name',
  '--heapsnapshot-near-heap-limit',
  '--heapsnapshot-signal',
  '--icu-data-dir',
  '--input-type',
  '--inspect-port',
  '--inspect-publish-uid',
  '--loader',
  '--localstorage-file',
  '--max-http-header-size',
  '--max-old-space-size-percentage',
  '--network-family-autoselection-attempt-timeout',
  '--openssl-config',
  '--process-timeout',
  '--redirect-warnings',
  '--report-dir',
  '--report-directory',
  '--report-filename',
  '--report-signal',
  '--require',
  '-r',
  '--run',
  '--secure-heap',
  '--secure-heap-min',
  '--snapshot-blob',
  '--stack-trace-limit',
  '--test-concurrency',
  '--test-coverage-branches',
  '--test-coverage-exclude',
  '--test-coverage-functions',
  '--test-coverage-include',
  '--test-coverage-lines',
  '--test-global-setup',
  '--test-isolation',
  '--test-name-pattern',
  '--test-random-seed',
  '--test-reporter',
  '--test-reporter-destination',
  '--test-rerun-failures',
  '--test-shard',
  '--test-skip-pattern',
  '--test-timeout',
  '--title',
  '--tls-cipher-list',
  '--tls-keylog',
  '--trace-event-categories',
  '--trace-event-file-pattern',
  '--trace-require-module',
  '--unhandled-rejections',
  '--use-largepages',
  '--v8-pool-size',
  '--vfs-load',
  '--watch-kill-signal',
  '--watch-path',
])

export async function importFlagModules(): Promise<void> {
  const parentURL = pathToFileURL(`${process.cwd()}/`).href
  for (const specifier of importFlags(process.env.NODE_OPTIONS ?? '', process.execArgv)) {
    await import(import.meta.resolve(specifier, parentURL))
  }
}

/** The values of --import, NODE_OPTIONS first, as in Node.js. */
export function importFlags(nodeOptions: string, execArgv: string[]): string[] {
  const result: string[] = []
  for (const args of [splitNodeOptions(nodeOptions), execArgv]) {
    for (let i = 0; i < args.length; i++) {
      const arg = args[i]!
      if (arg === '--') break
      if (arg === '--import' && i + 1 < args.length) result.push(args[++i]!)
      else if (arg.startsWith('--import=')) result.push(arg.slice('--import='.length))
      else if (TAKES_VALUE.has(arg)) i++
    }
  }
  return result
}
