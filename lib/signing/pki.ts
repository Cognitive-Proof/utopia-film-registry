// Certificates for signing video: the registry's claim signer, and the CAWG roots wallets' certificates must lead to.
//
// Production: CLAIM_KEY (PKCS#8 PEM, Ed25519) and CLAIM_CERTS (PEM, leaf first) from Secret Manager, and
// config/cawg-roots.pem (the Utopia CAWG Identity Root), or CAWG_ROOTS for another bundle. Without the claim
// certificate, everything but signing video works.
//
// Development: a claim certificate from the development CA (lib/identity.ts) and, beside the bundled roots, a
// development CAWG root in DATA_DIR, so that tests can give a test wallet a certificate.
import { createPrivateKey, createPublicKey, generateKeyPairSync, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import * as x509 from '@peculiar/x509'

import { DATA_DIR, PUBLIC_URL } from '../config'
import { devCa, makeRoot, pemBlocks, webKeys } from '../identity'

const EKU_CLAIM_SIGNING = '1.3.6.1.4.1.62558.2.1'
const EKU_DOCUMENT_SIGNING = '1.3.6.1.5.5.7.3.36'
const ED = { name: 'Ed25519' } as const

export class ClaimSignerNotReady extends Error {
  constructor() {
    super('The registry can’t sign video yet: its claim-signing key has no certificate (CLAIM_CERTS).')
  }
}

export type SigningPki = {
  claimKeyPem: string
  claimChainPem: string
  /** The accepted CAWG roots, DER. */
  cawgRoots: Uint8Array[]
  /** c2pa-rs settings (JSON) that trust the registry's own claim root and the CAWG roots. */
  settings: string
}

async function devClaim() {
  const keyFile = path.join(DATA_DIR, 'claim-key.pem')
  const chainFile = path.join(DATA_DIR, 'claim-chain.pem')
  const ca = await devCa()
  if (existsSync(keyFile) && existsSync(chainFile)) {
    const chainPem = readFileSync(chainFile, 'utf8')
    const [leaf, root] = pemBlocks(chainPem).map((p) => new X509Certificate(p))
    if (leaf && root && root.fingerprint256 === new X509Certificate(ca.cert.toString('pem')).fingerprint256 && Date.parse(leaf.validTo) > Date.now() + 86_400_000) {
      return { claimKeyPem: readFileSync(keyFile, 'utf8'), claimChainPem: chainPem }
    }
  }
  const claimKeyPem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
  const keys = await webKeys(claimKeyPem)
  const leaf = await x509.X509CertificateGenerator.create({
    serialNumber: Date.now().toString(16),
    subject: 'CN=Utopia Film Registry claim signer (development), O=Utopia World (testing only)',
    issuer: ca.cert.subject,
    notBefore: new Date(Date.now() - 60_000),
    notAfter: new Date(Date.now() + 365 * 86_400_000),
    publicKey: keys.publicKey,
    signingKey: (await webKeys(ca.keyPem)).privateKey,
    signingAlgorithm: ED,
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension([EKU_CLAIM_SIGNING], false),
      new x509.SubjectAlternativeNameExtension([{ type: 'url', value: `https://${new URL(PUBLIC_URL).host}/` }], false),
      await x509.AuthorityKeyIdentifierExtension.create(ca.cert, false),
      await x509.SubjectKeyIdentifierExtension.create(keys.publicKey, false),
    ],
  })
  const claimChainPem = `${leaf.toString('pem')}\n${ca.cert.toString('pem')}\n`
  writeFileSync(keyFile, claimKeyPem, { mode: 0o600 })
  writeFileSync(chainFile, claimChainPem)
  return { claimKeyPem, claimChainPem }
}

/** Development only: a CAWG root, kept in DATA_DIR/dev-cawg-root.pem and dev-cawg-root-key.pem. */
export const devCawgRoot = () => makeRoot('dev-cawg-root', 'CN=Development CAWG Root, O=Utopia World (testing only)')

async function load(): Promise<SigningPki> {
  const development = process.env.NODE_ENV !== 'production' && !process.env.CLAIM_KEY
  let claim: { claimKeyPem: string; claimChainPem: string }
  let rootsPem = readFileSync(process.env.CAWG_ROOTS ?? path.join(/* turbopackIgnore: true */ process.cwd(), 'config', 'cawg-roots.pem'), 'utf8')
  if (development) {
    mkdirSync(DATA_DIR, { recursive: true })
    claim = await devClaim()
    rootsPem += `\n${(await devCawgRoot()).cert.toString('pem')}\n`
  } else {
    if (!process.env.CLAIM_KEY || !process.env.CLAIM_CERTS) throw new ClaimSignerNotReady()
    claim = { claimKeyPem: readFileSync(process.env.CLAIM_KEY, 'utf8'), claimChainPem: readFileSync(process.env.CLAIM_CERTS, 'utf8') }
  }
  const chain = pemBlocks(claim.claimChainPem)
  const x = (key: ReturnType<typeof createPublicKey>) => key.export({ format: 'jwk' }).x
  if (chain.length < 2) throw new Error('CLAIM_CERTS must hold the leaf and its root')
  if (x(new X509Certificate(chain[0]!).publicKey) !== x(createPublicKey(createPrivateKey(claim.claimKeyPem)))) {
    throw new Error('the first certificate in CLAIM_CERTS is not for CLAIM_KEY')
  }
  const settings = JSON.stringify({
    version: 1,
    trust: {
      trust_config: `${EKU_CLAIM_SIGNING}\n${EKU_DOCUMENT_SIGNING}\n`,
      anchors: [
        { trust_uri: 'urn:utopia-film-registry:claim-root', trust_kind: 'manifest', trust_anchors: chain.at(-1) },
        { trust_uri: 'urn:utopia-film-registry:cawg-roots', trust_kind: 'cawg', trust_anchors: rootsPem },
      ],
    },
  })
  return { ...claim, cawgRoots: pemBlocks(rootsPem).map((p) => new Uint8Array(new X509Certificate(p).raw)), settings }
}

const g = globalThis as typeof globalThis & { __filmRegistrySigningPki?: Promise<SigningPki> }
export function signingPki(): Promise<SigningPki> {
  g.__filmRegistrySigningPki ??= load().catch((e) => {
    g.__filmRegistrySigningPki = undefined
    throw e
  })
  return g.__filmRegistrySigningPki
}
