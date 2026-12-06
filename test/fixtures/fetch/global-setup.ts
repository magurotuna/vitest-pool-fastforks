import { once } from "node:events"
import { createServer } from "node:http"
import type { TestProject } from "vitest/node"

declare module "vitest" {
  export interface ProvidedContext {
    port: number
  }
}

// An HTTP server in the main process. It keeps each connection open for 60
// seconds after the response, so fetch() in a test file leaves a socket open
// after the file. With the default of 5 seconds, the client closes the socket
// after about 3 seconds.
export default async function (project: TestProject) {
  const server = createServer((_request, response) => response.end("ok"))
  server.keepAliveTimeout = 60_000
  await once(server.listen(0, "127.0.0.1"), "listening")
  const address = server.address()
  if (address === null || typeof address === "string") throw new Error("no port")
  project.provide("port", address.port)
  return () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections()
      server.close(() => resolve())
    })
}
