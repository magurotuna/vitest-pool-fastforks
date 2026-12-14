import { appendFileSync } from "node:fs"
import { createRequire, registerHooks } from "node:module"
import { pathToFileURL } from "node:url"

export function recordPid(): void {
  appendFileSync(new URL(`./pids-${process.env.POOL}`, import.meta.url), `${process.pid}\n`)
}

export const requireFromHere = createRequire(import.meta.url)

export const usesFastForks = process.env.POOL === "fastforks" && process.channel === undefined

export const packageFileUrl = (specifier: string): string => pathToFileURL(requireFromHere.resolve(specifier)).href

export interface ObservedLoad {
  url: string
  format: string | null | undefined
  shortCircuit: boolean | undefined
}

export async function observeLoads<T>(fn: () => T | Promise<T>): Promise<{ value: T; loads: ObservedLoad[] }> {
  const loads: ObservedLoad[] = []
  const hooks = registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context)
      if (url.includes("/node_modules/typeless/")) {
        loads.push({
          url: url.slice(url.lastIndexOf("/node_modules/typeless/") + "/node_modules/".length),
          format: result.format,
          shortCircuit: result.shortCircuit,
        })
      }
      return result
    },
  })
  try {
    const value = await fn()
    return { value, loads }
  } finally {
    hooks.deregister()
  }
}
