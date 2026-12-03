// Like tsx before 4.21.1: the format commonjs for a .ts file outside a package
// with "type": "module".
export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier, context)
  return result.url.includes("/no-type/value.ts?") ? { ...result, format: "commonjs" } : result
}
