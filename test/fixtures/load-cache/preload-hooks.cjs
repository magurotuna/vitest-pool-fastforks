if (!process.env.VITEST_POOL_FASTFORKS_HOST) {
  const { registerHooks } = require("node:module")
  const { join } = require("node:path")
  const { pathToFileURL } = require("node:url")

  const dataUrl = pathToFileURL(join(__dirname, "node_modules/bom-shebang/data.json")).href
  const dualAUrl = pathToFileURL(join(__dirname, "node_modules/dual-format/a.js")).href
  const dualBUrl = pathToFileURL(join(__dirname, "node_modules/dual-format/b.js")).href

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "preload-json-attr") {
        return {
          url: dataUrl,
          format: "json",
          importAttributes: { type: "json" },
          shortCircuit: true,
        }
      }
      if (specifier === "dual-format-a-as-cjs") {
        return {
          url: dualAUrl,
          format: "commonjs",
          shortCircuit: true,
        }
      }
      if (specifier === "dual-format-b-as-cjs") {
        return {
          url: dualBUrl,
          format: "commonjs",
          shortCircuit: true,
        }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (context.importAttributes?.variant === "alt") {
        return {
          format: "module",
          source: 'export const value = "alt"\n',
          shortCircuit: true,
        }
      }
      return nextLoad(url, context)
    },
  })
}
