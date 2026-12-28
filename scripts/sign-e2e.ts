// End-to-end test of signing a video, against a running development registry (npm run db, npm run build:signer,
// npm run dev:fakes, then npm run test:sign). The wallet is credo-cawg's, with a certificate from the development CAWG
// root in data/, so it must run on the same machine and folder as the registry.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { registryUrls } from '@cognitive-proof/credo-cawg'

import { signingPki } from '../lib/signing/pki'
import { readVideo } from '../lib/signing/signer'
import { testWallet } from './test-wallet'

const BASE = (process.env.BASE_URL ?? 'http://localhost:3300').replace(/\/$/, '')
// To test a production build, which has no fake login: a development registry on the same database and secret, to sign up at
const AUTH_BASE = (process.env.AUTH_BASE_URL ?? BASE).replace(/\/$/, '')
const clip = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url))
const ok = (what: string) => console.log(`  ✓ ${what}`)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Job = { id: string; state: string; code: string; error?: string; signer?: { name?: string; email?: string }; invitation?: { url: string; qr: string } }

async function user(name: string) {
  const res = await fetch(`${AUTH_BASE}/api/auth/sign-up/email`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: AUTH_BASE },
    body: JSON.stringify({ name, email: `${name.toLowerCase()}-${Date.now()}@example.test`, password: 'correct-horse-battery' }),
  })
  assert.equal(res.status, 200, 'sign-up (is it running with npm run dev:fakes?)')
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  const req = (method: string, url: string, body?: BodyInit, type?: string) =>
    fetch(BASE + url, { method, headers: { cookie, origin: BASE, ...(type ? { 'content-type': type } : {}) }, body })
  const upload = (key: string, bytes: Uint8Array, filename: string, thumbnail: Uint8Array | null = clip('frame.jpg')) => {
    const form = new FormData()
    form.set('file', new File([new Uint8Array(bytes)], filename))
    if (thumbnail) form.set('thumbnail', new File([new Uint8Array(thumbnail)], 'frame.jpg'))
    return req('POST', `/api/films/${key}/sign`, form)
  }
  return { req, upload }
}

async function main() {
  const wallet = await testWallet()
  const mina = await user('Mina')
  const other = await user('Other')
  const made = await mina.req('POST', '/api/films', JSON.stringify({ title: 'Tide Lines', kind: 'short', year: 2026, credits: [] }), 'application/json')
  const film = await made.json()
  assert.ok(made.ok, JSON.stringify(film))
  const key: string = film.key ?? film.id
  const until = async (id: string, ...states: string[]): Promise<Job> => {
    for (let i = 0; i < 100; i++) {
      const job: Job = await (await mina.req('GET', `/api/films/${key}/sign/${id}`)).json()
      if (states.includes(job.state)) return job
      await wait(100)
    }
    throw new Error(`the job never became ${states}`)
  }
  const start = async (bytes: Uint8Array, name: string): Promise<Job> => {
    const res = await mina.upload(key, bytes, name)
    const body = await res.json()
    assert.equal(res.status, 201, JSON.stringify(body))
    return body
  }

  const pki = await signingPki()
  let signedMp4 = new Uint8Array()
  for (const [name, format] of [['clip.mp4', 'video/mp4'], ['clip.mov', 'video/quicktime']] as const) {
    const job = await start(clip(name), name)
    assert.equal(job.state, 'waiting')
    assert.match(job.invitation!.qr, /^<svg/)
    const signoff = await wallet.start(job.invitation!.url)
    assert.ok(signoff.request.purpose.includes('Tide Lines') && signoff.request.purpose.includes(job.code))
    assert.equal(signoff.request.thumbnail?.base64, clip('frame.jpg').toString('base64'))
    const registry = signoff.request.assertions.find((a) => a.label === 'cawg.registry')!
    assert.deepEqual(registryUrls(registry.content), [`${BASE}/f/${key}`])
    const outcome = await signoff.approve()
    assert.equal(outcome.status, 'signed')
    const done = await until(job.id, 'signed', 'failed')
    assert.equal(done.state, 'signed', done.error)
    assert.equal(done.signer?.email, wallet.email)

    const file = await mina.req('GET', `/api/films/${key}/sign/${job.id}/file`)
    assert.equal(file.status, 200)
    assert.ok(file.headers.get('content-disposition')?.includes(name.replace('.', '-signed.')))
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (outcome.status === 'signed') assert.equal(outcome.assetSha256, createHash('sha256').update(bytes).digest('base64url'))
    const store = await readVideo(format, bytes, pki.settings)
    assert.equal(store.validation_state, 'Trusted')
    assert.deepEqual(store.manifests[store.active_manifest!]!.assertions.find((a) => a.label === 'cawg.registry')?.data, {
      registries: [{ url: `${BASE}/f/${key}` }],
    })
    if (format === 'video/mp4') {
      signedMp4 = bytes
      assert.equal((await other.req('GET', `/api/films/${key}/sign/${job.id}/file`)).status, 404)
      assert.equal((await other.req('GET', `/api/films/${key}/sign/${job.id}`)).status, 404)
    }
    ok(`${name}: approved in the wallet, signed, downloaded; validates as trusted and names the film`)
  }
  ok('another user sees neither the signing nor the file')

  const again = await start(signedMp4, 'again.mp4')
  await (await wallet.start(again.invitation!.url)).approve()
  assert.equal((await until(again.id, 'signed', 'failed')).state, 'signed')
  ok('a file that is already signed can be signed again')

  const no = await start(clip('clip.mp4'), 'clip.mp4')
  await (await wallet.start(no.invitation!.url)).decline()
  assert.equal((await until(no.id, 'declined', 'failed')).state, 'declined')
  assert.equal((await mina.req('GET', `/api/films/${key}/sign/${no.id}/file`)).status, 404)
  ok('declined in the wallet: nothing is signed')

  const cancelled = await start(clip('clip.mp4'), 'clip.mp4')
  await mina.req('DELETE', `/api/films/${key}/sign/${cancelled.id}`)
  assert.equal((await until(cancelled.id, 'failed')).error, 'Cancelled.')
  const replaced = await start(clip('clip.mp4'), 'clip.mp4')
  const newer = await start(clip('clip.mp4'), 'clip.mp4')
  assert.match((await until(replaced.id, 'failed')).error!, /Replaced/)
  await mina.req('DELETE', `/api/films/${key}/sign/${newer.id}`)
  ok('a signing can be cancelled, and a new one replaces it')

  assert.equal((await other.upload(key, clip('clip.mp4'), 'clip.mp4')).status, 404)
  assert.equal((await fetch(`${BASE}/api/films/${key}/sign`, { method: 'POST', body: new FormData() })).status, 401)
  assert.equal((await mina.upload(key, Buffer.from('hello, I am not a video'), 'x.mp4')).status, 400)
  assert.equal((await mina.upload(key, clip('clip.mp4').subarray(0, 9000), 'cut.mp4')).status, 400)
  assert.equal((await mina.upload(key, new Uint8Array(21 * 1024 * 1024), 'big.mp4')).status, 413)
  assert.equal((await mina.upload(key, clip('clip.mp4'), 'clip.mp4', null)).status, 400)
  assert.equal((await mina.upload(key, clip('clip.mp4'), 'clip.mp4', Buffer.from('no'))).status, 400)
  assert.equal((await mina.upload(key, clip('clip.mp4'), 'clip.mp4', Buffer.concat([clip('frame.jpg'), Buffer.alloc(256 * 1024)]))).status, 400)
  ok('refused: someone else’s film, signed out, not a video, cut short, over 20 MB, no usable thumbnail')

  const unlisted = await testWallet({ revocationList: false })
  const unchecked = await start(clip('clip.mp4'), 'clip.mp4')
  await (await unlisted.start(unchecked.invitation!.url)).approve().then(() => assert.fail('signed without a revocation list'), () => undefined)
  assert.match((await until(unchecked.id, 'failed', 'signed')).error ?? '', /status of the certificate/)
  await unlisted.close()
  ok('refused: a certificate that doesn’t say where its revocation list is')

  // Boxes that add up around a movie header that is garbage
  const broken = Uint8Array.from(clip('clip.mp4'))
  const moov = Buffer.from(broken).indexOf('moov')
  for (let i = moov + 12; i < moov + 200; i++) broken[i] = 0xff
  const bad = await start(broken, 'broken.mp4')
  await (await wallet.start(bad.invitation!.url)).approve().then(() => assert.fail('signed a broken file'), () => undefined)
  assert.equal((await until(bad.id, 'failed', 'signed')).state, 'failed')
  assert.equal((await fetch(`${BASE}/health`)).status, 200)
  ok('a damaged file fails, and the registry carries on')
  await wallet.close()
}

main().then(
  () => (console.log('\nall passed'), process.exit(0)),
  (e) => (console.error('\nFAILED:', e), process.exit(1)),
)
