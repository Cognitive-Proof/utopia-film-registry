// The registry's DIDComm v2 agent (Credo). Wallets reach it over a WebSocket at /didcomm, which server.mjs hands here.
// The sign-off itself is credo-cawg's CawgSignoffRequester; this file only hosts it.
import 'reflect-metadata'

import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'

import { CawgSignoffRequesterModule } from '@cognitive-proof/credo-cawg'
import { Agent, type AgentContext, BaseLogger, CacheModule, DidsModule, InMemoryLruCache, KeyDidResolver, Kms, LogLevel, PeerDidResolver } from '@credo-ts/core'
import { DidCommModule, DidCommWsOutboundTransport } from '@credo-ts/didcomm'
import { agentDependencies, DidCommWsInboundTransport, NodeKeyManagementService } from '@credo-ts/node'
import { WebSocketServer } from 'ws'

import { PUBLIC_URL } from '../config'
import { MemoryKeyStorage, MemoryStorageModule } from './memory-storage'

const MAX_MESSAGE_BYTES = 256 * 1024
const MAX_SOCKETS = 100

/** Warnings and errors, without the message contents Credo attaches to them. */
class QuietLogger extends BaseLogger {
  #write(level: LogLevel, message: string, data?: Record<string, unknown>) {
    if (!this.isEnabled(level)) return
    const error = data?.error
    console.warn(`didcomm: ${message}${error instanceof Error ? ` (${error.message})` : ''}`)
  }
  test() {}
  trace() {}
  debug() {}
  info() {}
  warn(message: string, data?: Record<string, unknown>) { this.#write(LogLevel.Warn, message, data) }
  error(message: string, data?: Record<string, unknown>) { this.#write(LogLevel.Error, message, data) }
  fatal(message: string, data?: Record<string, unknown>) { this.#write(LogLevel.Fatal, message, data) }
}

type Upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => void

async function start(): Promise<{ context: AgentContext; upgrade: Upgrade }> {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })
  const signoffs = new CawgSignoffRequesterModule()
  const agent = new Agent({
    config: { logger: new QuietLogger(LogLevel.Warn), allowInsecureHttpUrls: PUBLIC_URL.startsWith('http://') },
    dependencies: agentDependencies,
    modules: {
      storage: new MemoryStorageModule(),
      cache: new CacheModule({ cache: new InMemoryLruCache({ limit: 100 }) }),
      kms: new Kms.KeyManagementModule({ backends: [new NodeKeyManagementService(new MemoryKeyStorage())] }),
      dids: new DidsModule({ resolvers: [new PeerDidResolver(), new KeyDidResolver()] }),
      didcomm: new DidCommModule({
        endpoints: [`${PUBLIC_URL.replace(/^http/, 'ws')}/didcomm`],
        didcommVersions: ['v2'],
        transports: { inbound: [new DidCommWsInboundTransport({ server: sockets })], outbound: [new DidCommWsOutboundTransport()] },
        // Out-of-band 2.0 has no handshake: the wallet's first message makes the connection
        connections: { autoAcceptConnections: true, autoCreateConnectionOnFirstMessage: true },
        credentials: false,
        proofs: false,
        mediator: false,
        mediationRecipient: false,
      }),
      signoffs,
    },
  })
  await agent.initialize()
  return {
    context: agent.context,
    upgrade(req, socket, head) {
      // Nobody but a wallet someone is waiting for has business here
      if (!signoffs.active || sockets.clients.size >= MAX_SOCKETS) return void socket.destroy()
      sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req))
    },
  }
}

const g = globalThis as typeof globalThis & { __filmRegistryDidcomm?: Promise<AgentContext>; __filmRegistryDidcommUpgrade?: Upgrade }

/** The agent, started when the first signing needs it. */
export function didcommAgent(): Promise<AgentContext> {
  g.__filmRegistryDidcomm ??= start().then(
    ({ context, upgrade }) => {
      g.__filmRegistryDidcommUpgrade = upgrade
      return context
    },
    (e) => {
      g.__filmRegistryDidcomm = undefined
      throw e
    },
  )
  return g.__filmRegistryDidcomm
}
