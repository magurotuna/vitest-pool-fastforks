import type { PoolOptions } from 'vitest/node'

// Flags that cannot run in a reused child process:
// - --inspect*: Environments have no debugger connection.
// - --no-node-snapshot: CreateEnvironment() needs the built-in snapshot of Node.js.
// - --process-timeout: Node.js counts from the start of the process, not per test file.
const FORKS_FLAG = /^--(inspect([-_](brk([-_]node)?|wait))?|no[-_]node[-_]snapshot|process[-_]timeout)(=|$)/
const COMPILATION_CACHE_FLAG = /^--?compilation[-_]cache$/

/** Whether these worker options need a separate child process for each test file. */
export function needsForks(poolOptions: PoolOptions, inspector = false): boolean {
  if (poolOptions.project.config.inspector?.enabled || usesVsCodeDebugger(poolOptions.env.VSCODE_INSPECTOR_OPTIONS)) {
    return true
  }
  const flags = [...splitNodeOptions(poolOptions.env.NODE_OPTIONS ?? ''), ...poolOptions.execArgv]
  return flags.some((arg) => FORKS_FLAG.test(arg) || (inspector && COMPILATION_CACHE_FLAG.test(arg)))
}

// VS Code sets VSCODE_INSPECTOR_OPTIONS in integrated terminals when Auto
// Attach is enabled. In "onlyWithFlag" mode, its bootloader attaches only when
// an --inspect* flag is also present (which FORKS_FLAG matches above).
function usesVsCodeDebugger(value: string | undefined): boolean {
  const own = value?.split(':::').findLast(Boolean)
  if (!own) return false
  try {
    const parsed: unknown = JSON.parse(own)
    return typeof parsed === 'object' && parsed !== null && Reflect.get(parsed, 'autoAttachMode') !== 'onlyWithFlag'
  } catch {
    return true
  }
}

/**
 * Splits NODE_OPTIONS like Node.js (`ParseNodeOptionsEnvVar` in
 * src/node_options.cc): spaces separate the options, a double quote anywhere
 * starts or ends a part that keeps its spaces, and in that part a backslash
 * escapes the next character.
 */
export function splitNodeOptions(value: string): string[] {
  const args: string[] = []
  let quoted = false
  let newArg = true
  for (let i = 0; i < value.length; i++) {
    let c = value[i]!
    if (c === '\\' && quoted) {
      // Node.js does not start with a backslash at the end.
      if (i + 1 === value.length) break
      c = value[++i]!
    } else if (c === ' ' && !quoted) {
      newArg = true
      continue
    } else if (c === '"') {
      quoted = !quoted
      continue
    }
    if (newArg) {
      args.push(c)
      newArg = false
    } else {
      args[args.length - 1] += c
    }
  }
  return args
}
