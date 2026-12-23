// The registry's server: Next.js, plus the WebSocket at /didcomm that wallets sign off over. Route handlers can't take
// WebSockets, and the DIDComm agent (lib/signing/didcomm.ts) lives in Next's bundle in this same process, so it leaves
// its upgrade handler on globalThis for this file to call.
//
//   node server.mjs [--dev]     PORT (3300), HOSTNAME
import { createServer } from 'node:http'

import next from 'next'

const dev = process.argv.includes('--dev')
if (!dev) process.env.NODE_ENV = 'production'
const port = Number(process.env.PORT ?? 3300)
const hostname = process.env.HOSTNAME && !dev ? process.env.HOSTNAME : undefined

const app = next({ dev, port, hostname: hostname ?? 'localhost' })
const handle = app.getRequestHandler()
const server = createServer((req, res) => void handle(req, res))

server.on('upgrade', (req, socket, head) => {
  // Next adds its own listener for its own paths (hot reload)
  if (req.url?.split('?')[0] !== '/didcomm') return
  const didcomm = globalThis.__filmRegistryDidcommUpgrade
  if (didcomm) didcomm(req, socket, head)
  else socket.destroy()
})

await app.prepare()
server.listen(port, hostname, () => console.log(`Utopia Film Registry on http://localhost:${port}${dev ? ' (development)' : ''}`))
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0))
