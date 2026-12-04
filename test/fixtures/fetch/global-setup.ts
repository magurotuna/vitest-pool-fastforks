import { createServer } from "node:http"
import type { TestProject } from "vitest/node"

declare module "vitest" {
  export interface ProvidedContext {
    port: number
  }
}

// An HTTP server in the main process. It keeps each connection open after the
// response, so fetch() in a test file leaves a socket open after the file.
export default async function (project: TestProject) {
  const server = createServer((_request, response) => response.end("ok"))
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (address === null || typeof address === "string") throw new Error("no port")
  project.provide("port", address.port)
  return () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections()
      server.close(() => resolve())
    })
}
