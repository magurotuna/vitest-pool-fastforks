export async function load(url, context, nextLoad) {
  const result = await nextLoad(url, context)
  const changed = url.endsWith("/node_modules/changed/index.js") || url.endsWith("/node_modules/cached/index.js")
  return changed ? { ...result, source: 'export default "changed"\n' } : result
}
