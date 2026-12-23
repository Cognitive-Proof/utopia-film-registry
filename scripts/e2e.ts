// End-to-end test against a running registry (npm run db, npm run dev:fakes, then npm run test:e2e).
//
// Signs in with the fake login (FAKE_LOGIN, localhost only: the real sign-in is Utopia ID, which needs a wallet), checks
// that Utopia ID sign-in starts correctly when a Utopia ID is running, adds people, registers a film, saves a second version, then checks:
//   - URLs: the film page, JSON by content negotiation, the current and numbered records
//   - each record: VC-JWT header, EdDSA signature by the x5c leaf, the chain to the development CA,
//     the leaf's SAN URI and documentSigning EKU, the key in the DID document
//   - each record's credential against the published context and SHACL shape (contexts never fetched)
//   - refusals: signed-out writes, someone else's film, bad input, shapes that must fail
//
//   BASE_URL=http://localhost:3300 npm run test:e2e
import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { compactVerify, decodeProtectedHeader } from 'jose'
import jsonld from 'jsonld'
import { DataFactory, Parser, Store } from 'n3'
import SHACLValidator from 'rdf-validate-shacl'

const BASE = (process.env.BASE_URL ?? 'http://localhost:3300').replace(/\/$/, '')
const ROOT = path.resolve(import.meta.dirname, '..')
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8')

const CONTEXTS: Record<string, unknown> = {
  'https://www.w3.org/ns/credentials/v2': JSON.parse(read('vocab/credentials-v2.jsonld')),
  'https://film-registry.utopia-world.dev/contexts/FilmRecord/v1.jsonld': JSON.parse(read('vocab/FilmRecord-v1.jsonld')),
}
const SHAPE_IRI = 'https://film-registry.utopia-world.dev/vocab/FilmRecord/v1#FilmRecordShape'
const EKU_DOCUMENT_SIGNING = '1.3.6.1.5.5.7.3.36'

let passed = 0
function ok(what: string) {
  passed++
  console.log(`  ✓ ${what}`)
}

/** A signed-in client: keeps BetterAuth's session cookie. */
class Client {
  cookie = ''
  async req(method: string, url: string, body?: unknown, accept = 'application/json') {
    const res = await fetch(BASE + url, {
      method,
      headers: {
        accept,
        origin: BASE,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(this.cookie ? { cookie: this.cookie } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    })
    const set = res.headers.getSetCookie()
    if (set.length) this.cookie = set.map((c) => c.split(';')[0]).join('; ')
    return res
  }
  async json(method: string, url: string, body?: unknown, expect = 200) {
    const res = await this.req(method, url, body)
    const text = await res.text()
    assert.equal(res.status, expect, `${method} ${url}: HTTP ${res.status} ${text}`)
    return text ? JSON.parse(text) : null
  }
}

async function signUp(name: string) {
  const c = new Client()
  const email = `${name.toLowerCase().replace(/\W/g, '')}-${Date.now()}@example.test`
  const res = await c.req('POST', '/api/auth/sign-up/email', { name, email, password: 'correct-horse-battery' })
  if (res.status === 404) throw new Error('email sign-up is off: start the registry with `npm run dev:fakes` (FAKE_LOGIN)')
  assert.equal(res.status, 200, `sign-up: HTTP ${res.status} ${await res.text()}`)
  assert.ok(c.cookie, 'sign-up set a session cookie')
  return c
}

async function shaclCheck(credential: Record<string, unknown>) {
  const nquads = (await jsonld.toRDF(credential as any, {
    format: 'application/n-quads',
    safe: true,
    documentLoader: async (url: string) => {
      if (!(url in CONTEXTS)) throw new Error(`context not pinned: ${url}`)
      return { documentUrl: url, document: CONTEXTS[url], contextUrl: null }
    },
  } as any)) as unknown as string
  const data = new Store(new Parser({ format: 'N-Quads' }).parse(nquads))
  const shapes = new Store(new Parser().parse(read('vocab/FilmRecord-v1.ttl')))
  shapes.addQuad(
    DataFactory.namedNode(SHAPE_IRI),
    DataFactory.namedNode('http://www.w3.org/ns/shacl#targetNode'),
    DataFactory.namedNode(credential.id as string),
  )
  const report = await new SHACLValidator(shapes as any).validate(data as any)
  return { conforms: report.conforms, messages: report.results.map((r: any) => `${r.path?.value}: ${r.message?.map((m: any) => m.value).join(' ')}`) }
}

async function checkRecord(jwt: string, expect: { film: string; version: number; did: string; didKey: Record<string, unknown> }) {
  const header = decodeProtectedHeader(jwt) as Record<string, any>
  assert.equal(header.alg, 'EdDSA')
  assert.equal(header.typ, 'vc+jwt')
  assert.equal(header.cty, 'vc')
  assert.equal(header.kid, `${expect.did}#key-1`)
  assert.ok(Array.isArray(header.x5c) && header.x5c.length >= 1, 'x5c present')

  const chain = (header.x5c as string[]).map((b64) => new X509Certificate(Buffer.from(b64, 'base64')))
  const leaf = chain[0]!
  const { payload } = await compactVerify(jwt, leaf.publicKey)
  const vc = JSON.parse(new TextDecoder().decode(payload))

  // The chain reaches the development CA, and the leaf names this registry's origin with documentSigning.
  const ca = new X509Certificate(read('data/dev-ca.pem'))
  assert.ok(leaf.verify(chain[1]?.publicKey ?? ca.publicKey), 'leaf is signed by the next certificate')
  assert.ok(chain.at(-1)!.verify(ca.publicKey), 'chain ends at the development CA')
  assert.ok(leaf.subjectAltName?.includes(`URI:https://${new URL(BASE).host}/`), `SAN URI names the did:web origin: ${leaf.subjectAltName}`)
  assert.ok(leaf.keyUsage?.includes(EKU_DOCUMENT_SIGNING), `EKU documentSigning: ${leaf.keyUsage}`)
  const leafX = leaf.publicKey.export({ format: 'jwk' }).x
  assert.equal(leafX, expect.didKey.x, 'the DID document key is the certificate key')

  assert.deepEqual(vc['@context'], Object.keys(CONTEXTS))
  assert.deepEqual(vc.type, ['VerifiableCredential', 'FilmRecord'])
  assert.equal(vc.issuer, expect.did)
  assert.equal(vc.id, `${expect.film}/v/${expect.version}`)
  assert.equal(vc.credentialSubject.id, expect.film)
  assert.equal(vc.credentialSubject.version, expect.version)
  assert.ok(!Number.isNaN(Date.parse(vc.validFrom)))

  const shacl = await shaclCheck(vc)
  assert.ok(shacl.conforms, `record conforms to the shape:\n${shacl.messages.join('\n')}`)
  return vc
}

async function main() {
  console.log(`Registry at ${BASE}`)
  const health = await fetch(`${BASE}/health`)
  assert.equal(health.status, 200, 'GET /health')
  ok('health')

  const alice = await signUp('Alice Maker')
  ok('signed up (fake login)')

  // Utopia ID: the sign-in starts at its /authorize, with PKCE and only the scopes the registry needs.
  const issuer = (process.env.UTOPIA_ID_ISSUER ?? 'http://localhost:4102').replace(/\/$/, '')
  const discovery = await fetch(`${issuer}/.well-known/openid-configuration`).catch(() => null)
  if (discovery?.ok) {
    const { authorization_endpoint } = await discovery.json()
    const start = await new Client().json('POST', '/api/auth/sign-in/social', { provider: 'utopia-id', callbackURL: '/films' })
    const url = new URL(start.url)
    assert.equal(`${url.origin}${url.pathname}`, authorization_endpoint)
    assert.equal(url.searchParams.get('client_id'), 'utopia-film-registry')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    assert.deepEqual(url.searchParams.get('scope')?.split(' ').sort(), ['openid', 'profile'])
    assert.equal(url.searchParams.get('redirect_uri'), `${BASE}/api/auth/callback/utopia-id`)
    ok('Utopia ID sign-in starts at /authorize with PKCE, openid and profile')
  } else {
    console.log(`  - skipped the Utopia ID check: nothing answers at ${issuer}`)
  }

  // People: one new person per credit, plus an organization.
  const ren = await alice.json('POST', '/api/people', { name: 'Ren Stone' }, 201)
  const kai = await alice.json('POST', '/api/people', { name: 'Kai Vale' }, 201)
  const sam = await alice.json('POST', '/api/people', { name: 'Sam Reef' }, 201)
  const studio = await alice.json('POST', '/api/people', { name: 'Harbor Light Studio', kind: 'organization' }, 201)
  assert.equal(studio.kind, 'organization')
  const found = await alice.json('GET', '/api/people?q=ren%20st')
  assert.ok(found.some((p: any) => p.key === ren.key), 'search finds Ren Stone')
  ok('people added and found')

  const v1Body = {
    title: 'Tidal Glass',
    kind: 'feature',
    year: 2026,
    credits: [
      { personId: kai.key, job: 'director', creditedAs: 'K. Vale', billingOrder: 1 },
      { personId: ren.key, job: 'actor', character: 'Mara', billingOrder: 1 },
      { personId: ren.key, job: 'actor', character: 'Mira', billingOrder: 1 },
      { personId: studio.key, job: 'production_company', billingOrder: 1 },
    ],
  }
  const created = await alice.json('POST', '/api/films', v1Body, 201)
  const key: string = created.key
  const film = `${BASE}/f/${key}`
  assert.equal(created.id, film)
  assert.equal(created.version, 1)
  assert.deepEqual(created['cawg.registry'], { registries: [{ url: film }] })
  ok(`film registered: ${film}`)

  const v2Body = {
    ...v1Body,
    credits: [...v1Body.credits, { personId: sam.key, job: 'camera_operator', status: 'uncredited' }],
  }
  const updated = await alice.json('PUT', `/api/films/${key}`, v2Body)
  assert.equal(updated.version, 2)
  assert.equal(updated.id, film, 'the URL stays the same')
  ok('second version saved')

  // The same URL: a page for a browser, JSON for a client.
  const page = await fetch(film, { headers: { accept: 'text/html' } })
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type') ?? '', /text\/html/)
  assert.match(await page.text(), /Tidal Glass/)
  const asJson = await (await fetch(film, { headers: { accept: 'application/json' } })).json()
  assert.equal(asJson.version, 2)
  assert.equal(asJson.credits.length, 5)
  const v1Json = await (await fetch(`${film}/v/1`, { headers: { accept: 'application/json' } })).json()
  assert.equal(v1Json.version, 1)
  assert.equal(v1Json.credits.length, 4)
  ok('film URL serves HTML and JSON; version 1 stays readable')

  // The DID document and the records.
  const did = `did:web:${encodeURIComponent(new URL(BASE).host)}`
  const didDoc = await (await fetch(`${BASE}/.well-known/did.json`)).json()
  assert.equal(didDoc.id, did)
  assert.deepEqual(didDoc.assertionMethod, [`${did}#key-1`])
  const didKey = didDoc.verificationMethod[0].publicKeyJwk
  assert.ok(!('d' in didKey), 'no private key in the DID document')
  ok('DID document')

  const current = await fetch(`${film}/record?download=1`)
  assert.equal(current.status, 200)
  assert.equal(current.headers.get('content-type'), 'application/vc+jwt')
  assert.match(current.headers.get('content-disposition') ?? '', new RegExp(`film-${key}-v2\\.jwt`))
  const vc2 = await checkRecord(await current.text(), { film, version: 2, did, didKey })
  assert.equal(vc2.credentialSubject.credit.length, 5)
  const uncredited = vc2.credentialSubject.credit.find((c: any) => c.job === 'camera_operator')
  assert.equal(uncredited.creditStatus, 'uncredited')
  assert.equal(uncredited.contributor.id, `${BASE}/p/${sam.key}`)
  ok('current record: signature, chain, SAN, EKU, DID key, shape')

  const r1 = await fetch(`${film}/v/1/record`)
  assert.match(r1.headers.get('cache-control') ?? '', /immutable/)
  const vc1 = await checkRecord(await r1.text(), { film, version: 1, did, didKey })
  assert.equal(vc1.credentialSubject.credit.length, 4)
  ok('version 1 record still verifies and is unchanged')

  // Shapes that must fail.
  const bad = structuredClone(vc2)
  bad.credentialSubject.credit[4] = { ...uncredited, creditedAs: 'S. Reef' }
  assert.equal((await shaclCheck(bad)).conforms, false, 'uncredited with a printed name is rejected')
  const bad2 = structuredClone(vc2)
  bad2.credentialSubject.credit[0].character = 'Narrator'
  assert.equal((await shaclCheck(bad2)).conforms, false, 'a crew credit naming a character is rejected')
  const bad3 = structuredClone(vc2)
  bad3.credentialSubject.extra = 'x'
  await assert.rejects(shaclCheck(bad3), 'an undefined term fails JSON-LD safe mode')
  ok('shape rejects malformed records')

  // Refusals.
  const anon = new Client()
  assert.equal((await anon.req('POST', '/api/films', v1Body)).status, 401)
  assert.equal((await anon.req('PUT', `/api/films/${key}`, v1Body)).status, 401)
  const bob = await signUp('Bob Other')
  assert.equal((await bob.req('PUT', `/api/films/${key}`, v1Body)).status, 404, "Bob can't edit Alice's film")
  assert.equal((await bob.req('GET', `/api/films/${key}`)).status, 404)
  for (const [what, body] of [
    ['no title', { ...v1Body, title: '  ' }],
    ['unknown job', { ...v1Body, credits: [{ personId: ren.key, job: 'best_boy_grip_assistant' }] }],
    ['unknown person', { ...v1Body, credits: [{ personId: 'ZZZZZZZZZZ', job: 'actor' }] }],
    ['uncredited with a name', { ...v1Body, credits: [{ personId: sam.key, job: 'gaffer', status: 'uncredited', creditedAs: 'S.' }] }],
    ['character on crew', { ...v1Body, credits: [{ personId: kai.key, job: 'editor', character: 'Mara' }] }],
    ['bad year', { ...v1Body, year: 99 }],
  ] as const) {
    const res = await alice.req('POST', '/api/films', body)
    assert.equal(res.status, 400, `${what}: HTTP ${res.status}`)
  }
  assert.equal((await fetch(`${BASE}/f/${key}/v/9/record`)).status, 404)
  assert.equal((await fetch(`${BASE}/f/nope!/record`)).status, 404)
  const afterBob = await (await fetch(film, { headers: { accept: 'application/json' } })).json()
  assert.equal(afterBob.version, 2, 'nothing changed the film')
  ok('refusals: signed out, not the owner, bad input, missing versions')

  console.log(`\n${passed} checks passed.`)
}

main().catch((e) => {
  console.error('\nFAILED:', e)
  process.exit(1)
})
