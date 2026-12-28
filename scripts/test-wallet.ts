// For the tests: a CAWG certificate from the development CAWG root (lib/signing/pki.ts), and a wallet that holds one.
import 'reflect-metadata'

import { generateKeyPairSync } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { CawgSignoff, CawgSignoffModule, certificateFingerprint, saveCawgCertificate } from '@cognitive-proof/credo-cawg'
import { Agent, ConsoleLogger, DidKey, DidsModule, KeyDidResolver, Kms, LogLevel, PeerDidResolver } from '@credo-ts/core'
import { DidCommModule, DidCommWsOutboundTransport } from '@credo-ts/didcomm'
import { agentDependencies, NodeKeyManagementService } from '@credo-ts/node'

import * as x509 from '@peculiar/x509'

import { webKeys } from '../lib/identity'
import { MemoryKeyStorage, MemoryStorageModule } from '../lib/signing/memory-storage'
import { devCawgRoot } from '../lib/signing/pki'

/** Serves the development root's revocation list, which is empty: whoever checks a certificate reads it. */
async function serveCrl() {
  const root = await devCawgRoot()
  const { privateKey } = await webKeys(root.keyPem)
  const server = createServer(async (_req, res) => {
    const crl = await x509.X509CrlGenerator.create({
      issuer: root.cert.subject,
      thisUpdate: new Date(Date.now() - 60_000),
      nextUpdate: new Date(Date.now() + 3_600_000),
      signingKey: privateKey,
      signingAlgorithm: { name: 'Ed25519' },
      extensions: [await x509.AuthorityKeyIdentifierExtension.create(root.cert, false)],
    })
    res.writeHead(200, { 'content-type': 'application/pkix-crl' }).end(Buffer.from(crl.rawData))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  server.unref()
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/crl`, close: () => server.close() }
}

/** did:web over plain HTTP for a registry on this machine. Everything else is resolved as the DID method says. */
async function resolveDid(did: string) {
  const host = decodeURIComponent(did.split(':')[2] ?? '')
  const scheme = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? 'http' : 'https'
  const res = await fetch(`${scheme}://${host}/.well-known/did.json`)
  if (!res.ok) throw new Error(`${did} could not be resolved: ${res.status}`)
  return res.json()
}

/** `crlUrl`: where the certificate says its revocation list is. Without one, no wallet or service accepts a sign-off. */
export async function testParticipant({ email = 'participant@example.com', crlUrl }: { email?: string; crlUrl?: string } = {}) {
  const root = await devCawgRoot()
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const keys = await webKeys(keyPem)
  const start = Date.now() - 60_000
  const leaf = await x509.X509CertificateGenerator.create({
    serialNumber: Date.now().toString(16),
    subject: 'CN=Pat Participant, O=Utopia World (testing only)',
    issuer: root.cert.subject,
    notBefore: new Date(start),
    notAfter: new Date(start + 30 * 86_400_000),
    publicKey: keys.publicKey,
    signingKey: (await webKeys(root.keyPem)).privateKey,
    signingAlgorithm: { name: 'Ed25519' },
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension(['1.3.6.1.5.5.7.3.36'], false),
      new x509.SubjectAlternativeNameExtension([{ type: 'email', value: email }], false),
      await x509.AuthorityKeyIdentifierExtension.create(root.cert, false),
      await x509.SubjectKeyIdentifierExtension.create(keys.publicKey, false),
      ...(crlUrl ? [new x509.CRLDistributionPointsExtension([crlUrl])] : []),
    ],
  })
  return { privateKey, publicKey, keyPem, chain: [Buffer.from(leaf.rawData), Buffer.from(root.cert.rawData)], chainPem: `${leaf.toString('pem')}\n${root.cert.toString('pem')}\n`, rootPem: root.cert.toString('pem'), email }
}

/** A headless wallet: a Credo agent with credo-cawg's wallet side, holding a certificate from the development root.
 *  `revocationList: false`: the certificate doesn't say where its revocation list is, so sign-offs with it are refused. */
export async function testWallet({ revocationList = true } = {}) {
  const crl = await serveCrl()
  const participant = await testParticipant({ crlUrl: revocationList ? crl.url : undefined })
  const agent = new Agent({
    config: { allowInsecureHttpUrls: true, logger: new ConsoleLogger(LogLevel.Off) },
    dependencies: agentDependencies,
    modules: {
      storage: new MemoryStorageModule(),
      kms: new Kms.KeyManagementModule({ backends: [new NodeKeyManagementService(new MemoryKeyStorage())] }),
      dids: new DidsModule({ resolvers: [new PeerDidResolver(), new KeyDidResolver()] }),
      didcomm: new DidCommModule({
        endpoints: [],
        didcommVersions: ['v2'],
        transports: { inbound: [], outbound: [new DidCommWsOutboundTransport()] },
        connections: { autoAcceptConnections: true },
        credentials: false,
        proofs: false,
        mediator: false,
        mediationRecipient: false,
      }),
      signoff: new CawgSignoffModule({ trust: { resolveDid } }),
    },
  })
  await agent.initialize()
  const jwk = participant.privateKey.export({ format: 'jwk' }) as { kty: 'OKP'; crv: 'Ed25519'; x: string; d: string }
  const { keyId } = await agent.kms.importKey({ privateJwk: { ...jwk, kid: 'cawg' } })
  await saveCawgCertificate(agent.context, {
    serial: '1',
    chainPem: participant.chainPem,
    keyId,
    didKey: new DidKey(Kms.PublicJwk.fromPublicJwk({ kty: 'OKP', crv: 'Ed25519', x: jwk.x })).did,
    email: participant.email,
    notAfter: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    method: 'enrollment',
    rootFingerprint: certificateFingerprint(participant.chain[1]!),
    issuedAt: new Date().toISOString(),
  })
  return {
    email: participant.email,
    start: (invitationUrl: string) => CawgSignoff.start(agent.context, { invitationUrl }),
    close: async () => {
      crl.close()
      await agent.shutdown()
    },
  }
}
