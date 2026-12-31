// The registry's issuer identity: did:web for its origin, one Ed25519 key, and a certificate chain for that key.
//
// Production: ISSUER_KEY is the key (PKCS#8 PEM) and ISSUER_CERTS its chain from the Utopia CA (PEM, leaf first),
// both mounted from Secret Manager. The leaf must name the registry's origin as a SAN URI and carry the
// documentSigning EKU: that is what credential-verifying-service checks.
//
// Bootstrap: with ISSUER_KEY but no ISSUER_CERTS the registry starts and serves its DID document (without x5c),
// which is what the Utopia CA's did-web proofing needs before it certifies the key. Until the chain is added,
// saving a film fails with IssuerNotCertified: a record without x5c would not pass the verifier.
//
// Renewal: the Utopia CA certifies a key once, so each certificate after the first is for a new key. PUBLISHED_KEYS lists
// every key the registry has had and the next one, as a JWKS (utopia-world's deploy/certify.sh makes it). The DID document
// has them all, so what an old key signed still verifies; ISSUER_KEY, one of them, signs.
//
// Development: without ISSUER_KEY a key, a throwaway "development" root CA and a leaf certificate are made once in
// DATA_DIR. The root is in data/dev-ca.pem for a verifier to trust. Never trust it anywhere else.
import { createPrivateKey, createPublicKey, generateKeyPairSync, webcrypto, type KeyObject, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import * as x509 from '@peculiar/x509'

import { DATA_DIR, PUBLIC_URL } from './config'

x509.cryptoProvider.set(webcrypto as unknown as Crypto)

const ED = { name: 'Ed25519' } as const
const EKU_DOCUMENT_SIGNING = '1.3.6.1.5.5.7.3.36'
export const KEY_FRAGMENT = 'key-1'

type PublicJwk = { kty: 'OKP'; crv: 'Ed25519'; x: string }
export type PublishedKey = PublicJwk & { kid: string; x5c?: string[] }

export type IssuerIdentity = {
  did: string
  kid: string
  privateKey: KeyObject
  publicJwk: PublicJwk
  /** base64 DER, leaf first, as a JWS x5c header carries it. Empty until the key is certified. */
  x5c: string[]
  didDocument: Record<string, unknown>
  development: boolean
}

/** did:web for an origin: https://film-registry.utopia-world.dev → did:web:film-registry.utopia-world.dev (a port becomes %3A). */
export function didWebFor(publicUrl: string): string {
  const url = new URL(publicUrl)
  const rest = url.pathname.replace(/\/$/, '')
  return `did:web:${encodeURIComponent(url.host)}${rest ? rest.split('/').join(':') : ''}`
}

export const pemBlocks = (pem: string) => pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []
const toX5c = (pem: string) => pem.replace(/-----(BEGIN|END) CERTIFICATE-----|\s/g, '')

export async function webKeys(privatePem: string) {
  const der = createPrivateKey(privatePem).export({ type: 'pkcs8', format: 'der' })
  const privateKey = await webcrypto.subtle.importKey('pkcs8', der, ED, true, ['sign'])
  const spki = createPublicKey(privatePem).export({ type: 'spki', format: 'der' })
  const publicKey = await webcrypto.subtle.importKey('spki', spki, ED, true, ['verify'])
  return { privateKey, publicKey }
}

/** Makes (once) a development root CA, kept in DATA_DIR as `<name>.pem` and `<name>-key.pem`. */
export async function makeRoot(name: string, subject: string) {
  const certFile = path.join(DATA_DIR, `${name}.pem`)
  const keyFile = path.join(DATA_DIR, `${name}-key.pem`)
  if (!existsSync(certFile) || !existsSync(keyFile)) {
    const keys = (await webcrypto.subtle.generateKey(ED, true, ['sign', 'verify'])) as webcrypto.CryptoKeyPair
    const cert = await x509.X509CertificateGenerator.createSelfSigned({
      serialNumber: Date.now().toString(16),
      name: subject,
      notBefore: new Date(Date.now() - 60_000),
      notAfter: new Date(Date.now() + 10 * 365 * 86_400_000),
      keys: keys as unknown as CryptoKeyPair,
      signingAlgorithm: ED,
      extensions: [
        new x509.BasicConstraintsExtension(true, 0, true),
        new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign, true),
        await x509.SubjectKeyIdentifierExtension.create(keys.publicKey as unknown as CryptoKey, false),
      ],
    })
    const pkcs8 = Buffer.from(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey))
    writeFileSync(keyFile, createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' }).export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
    writeFileSync(certFile, cert.toString('pem') + '\n')
    console.warn(`made a development CA in ${certFile}: testing only`)
  }
  return { cert: new x509.X509Certificate(readFileSync(certFile, 'utf8')), keyPem: readFileSync(keyFile, 'utf8') }
}

/** The development root CA for the registry's own certificates. */
export const devCa = () => makeRoot('dev-ca', 'CN=Utopia Film Registry Development CA, O=Utopia World (testing only)')

/** Makes the development leaf for the issuer key, again whenever the origin changes. Returns the chain PEM. */
async function devChain(issuerPem: string): Promise<string> {
  const chainFile = path.join(DATA_DIR, 'issuer-chain.pem')
  // did:web always resolves over https, so the SAN names the https origin even when developing over http.
  const san = `https://${new URL(PUBLIC_URL).host}/`
  if (existsSync(chainFile)) {
    const pem = readFileSync(chainFile, 'utf8')
    const leaf = new X509Certificate(pemBlocks(pem)[0] ?? '')
    const sameKey = leaf.publicKey.export({ format: 'jwk' }).x === createPublicKey(issuerPem).export({ format: 'jwk' }).x
    const valid = new Date(leaf.validTo).getTime() > Date.now() + 86_400_000
    if (sameKey && valid && leaf.subjectAltName?.includes(`URI:${san}`)) return pem
  }
  const ca = await devCa()
  const caKeys = await webKeys(ca.keyPem)
  const issuer = await webKeys(issuerPem)
  const leaf = await x509.X509CertificateGenerator.create({
    serialNumber: Date.now().toString(16),
    subject: 'CN=Utopia Film Registry (development), O=Utopia World (testing only)',
    issuer: ca.cert.subject,
    notBefore: new Date(Date.now() - 60_000),
    notAfter: new Date(Date.now() + 365 * 86_400_000),
    publicKey: issuer.publicKey,
    signingKey: caKeys.privateKey,
    signingAlgorithm: ED,
    extensions: [
      new x509.BasicConstraintsExtension(false, undefined, true),
      new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature, true),
      new x509.ExtendedKeyUsageExtension([EKU_DOCUMENT_SIGNING], false),
      new x509.SubjectAlternativeNameExtension([{ type: 'url', value: san }], false),
      await x509.AuthorityKeyIdentifierExtension.create(ca.cert, false),
      await x509.SubjectKeyIdentifierExtension.create(issuer.publicKey, false),
    ],
  })
  const pem = `${leaf.toString('pem')}\n${ca.cert.toString('pem')}\n`
  writeFileSync(chainFile, pem)
  return pem
}

/**
 * The DID document, and the id of our own key in it. `published`: the JWKS in PUBLISHED_KEYS, whose kids are the ids'
 * fragments. Without it our own key is the only one.
 */
export function didDocumentFor(did: string, own: PublicJwk, x5c: string[], published?: string) {
  const keys: PublishedKey[] = published ? JSON.parse(published).keys : [{ kid: KEY_FRAGMENT, ...own }]
  for (const key of keys) {
    if (!/^[\w-]+$/.test(key.kid) || key.kty !== 'OKP' || key.crv !== 'Ed25519' || !key.x) throw new Error('PUBLISHED_KEYS must hold Ed25519 keys, each with a kid')
  }
  if (new Set(keys.map((key) => key.kid)).size !== keys.length) throw new Error('PUBLISHED_KEYS has two keys with the same kid')
  const ours = keys.find((key) => key.x === own.x)
  if (!ours) throw new Error('the issuer key is not in PUBLISHED_KEYS')
  const method = (key: PublishedKey) => {
    const chain = key === ours ? x5c : (key.x5c ?? [])
    return { id: `${did}#${key.kid}`, type: 'JsonWebKey', controller: did, publicKeyJwk: { kty: key.kty, crv: key.crv, x: key.x, ...(chain.length ? { x5c: chain } : {}) } }
  }
  const verificationMethod = keys.map(method)
  return {
    kid: `${did}#${ours.kid}`,
    didDocument: {
      '@context': ['https://www.w3.org/ns/did/v1', 'https://w3id.org/security/jwk/v1'],
      id: did,
      verificationMethod,
      assertionMethod: verificationMethod.map((m) => m.id),
    },
  }
}

async function load(): Promise<IssuerIdentity> {
  let keyPem: string
  let chainPem: string | undefined
  const development = !process.env.ISSUER_KEY
  if (!development) {
    keyPem = readFileSync(process.env.ISSUER_KEY!, 'utf8')
    if (process.env.ISSUER_CERTS) chainPem = readFileSync(process.env.ISSUER_CERTS, 'utf8')
    else console.warn('ISSUER_KEY is set but ISSUER_CERTS is not: serving the DID document, but not signing records')
  } else {
    if (process.env.NODE_ENV === 'production' && !process.env.ALLOW_DEV_ISSUER) {
      throw new Error('ISSUER_KEY and ISSUER_CERTS must be set in production (or set ALLOW_DEV_ISSUER=1 for a test deploy)')
    }
    mkdirSync(DATA_DIR, { recursive: true })
    const keyFile = path.join(DATA_DIR, 'issuer-key.pem')
    if (!existsSync(keyFile)) {
      const { privateKey } = generateKeyPairSync('ed25519')
      writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 })
      console.warn(`no ISSUER_KEY: made a development issuer key in ${keyFile}`)
    }
    keyPem = readFileSync(keyFile, 'utf8')
    chainPem = await devChain(keyPem)
  }

  const privateKey = createPrivateKey(keyPem)
  const jwk = privateKey.export({ format: 'jwk' }) as { kty?: string; crv?: string; x?: string }
  if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.x) throw new Error('the issuer key must be Ed25519')

  const blocks = chainPem === undefined ? [] : pemBlocks(chainPem)
  if (chainPem !== undefined) {
    if (!blocks.length) throw new Error('the issuer certificate chain holds no certificates')
    const leaf = new X509Certificate(blocks[0]!)
    if (leaf.publicKey.export({ format: 'jwk' }).x !== jwk.x) throw new Error('the first certificate in the chain is not for the issuer key')
  }

  const did = didWebFor(PUBLIC_URL)
  const publicJwk = { kty: 'OKP' as const, crv: 'Ed25519' as const, x: jwk.x }
  const x5c = blocks.map(toX5c)
  const { kid, didDocument } = didDocumentFor(did, publicJwk, x5c, process.env.PUBLISHED_KEYS)
  return { did, kid, privateKey, publicJwk, x5c, didDocument, development }
}

/** The issuer key has no certificate chain yet (ISSUER_CERTS is not set), so records can't be signed. */
export class IssuerNotCertified extends Error {
  constructor() {
    super('The registry is not ready to sign records yet: its key has no certificate (ISSUER_CERTS). Try again later.')
  }
}

const g = globalThis as typeof globalThis & { __filmRegistryIdentity?: Promise<IssuerIdentity> }

/** The issuer identity, loaded (and in development made) once per process. */
export function issuerIdentity(): Promise<IssuerIdentity> {
  g.__filmRegistryIdentity ??= load().catch((e) => {
    g.__filmRegistryIdentity = undefined
    throw e
  })
  return g.__filmRegistryIdentity
}
