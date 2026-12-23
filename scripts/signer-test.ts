// Tests the WASM signer without a server or a wallet app: npm run test:signer
// (after npm run build:signer).
import assert from 'node:assert/strict'
import { createHash, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { signingPki } from '../lib/signing/pki'
import { readVideo, signVideo, type SignOptions, type VideoFormat, type WalletSign } from '../lib/signing/signer'
import { testParticipant } from './test-wallet'

const registry = { registries: [{ url: 'https://film-registry.utopia-world.dev/f/arqwmiAVdD' }] }
const ok = (what: string) => console.log(`  ✓ ${what}`)

async function main() {
  const pki = await signingPki()
  const wallet = await testParticipant()
  const options = (title: string): SignOptions => ({
    manifest: {
      title,
      claim_generator_info: [{ name: 'Utopia Film Registry', version: '1' }],
      assertions: [{ label: 'cawg.registry', data: registry, created: true }],
    },
    claimChainPem: pki.claimChainPem,
    claimKeyPem: pki.claimKeyPem,
    walletChain: wallet.chain.map((c) => c.toString('base64')),
    walletKey: Buffer.from(wallet.publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('base64'),
    referenced: ['c2pa.actions.v2', 'cawg.registry'],
    roles: ['cawg.creator'],
    checked: ['cawg.registry'],
    settings: pki.settings,
  })
  const walletSign: WalletSign = async (tbs, checked) => {
    const hash = createHash('sha256').update(checked['cawg.registry']!).digest()
    assert.ok(Buffer.from(tbs).includes(hash), 'the bytes sent for cawg.registry hash to a reference in what is signed')
    assert.ok(Buffer.from(checked['cawg.registry']!).includes(registry.registries[0]!.url))
    return new Uint8Array(sign(null, tbs, wallet.privateKey))
  }

  let mp4 = new Uint8Array()
  for (const [file, format] of [['clip.mp4', 'video/mp4'], ['clip.mov', 'video/quicktime']] as [string, VideoFormat][]) {
    const asset = readFileSync(new URL(`./fixtures/${file}`, import.meta.url))
    const { signed, store, identity } = await signVideo(format, asset, options(file), walletSign)
    const active = store.manifests[store.active_manifest!]!
    const codes = (kind: 'success' | 'failure') => (store.validation_results?.activeManifest?.[kind] ?? []).map((s) => s.code)
    assert.deepEqual(codes('failure'), [])
    assert.equal(store.validation_state, 'Trusted')
    for (const code of ['signingCredential.trusted', 'assertion.bmffHash.match', 'cawg.x509.credential.trusted']) assert.ok(codes('success').includes(code), `${code} in ${codes('success')}`)
    assert.deepEqual(active.assertions.find((a) => a.label === 'cawg.registry')?.data, registry)
    assert.ok(identity.length > 500)
    if (format === 'video/mp4') mp4 = new Uint8Array(signed)
    ok(`${file}: signed; claim and identity trusted, video hash matches, cawg.registry in place`)
  }

  const again = await signVideo('video/mp4', mp4, options('again.mp4'), walletSign)
  assert.equal(again.store.validation_state, 'Trusted')
  assert.equal(Object.keys(again.store.manifests).length, 2)
  ok('a file with a manifest keeps it, as the parent')

  const changed = Uint8Array.from(mp4)
  const at = Buffer.from(changed).lastIndexOf('mdat') + 200
  changed[at] = changed[at]! ^ 0xff
  assert.equal((await readVideo('video/mp4', changed, pki.settings)).validation_state, 'Invalid')
  ok('a changed file is invalid')

  await assert.rejects(signVideo('video/mp4', mp4, options('x'), async () => new Uint8Array(64)), /does not verify/)
  await assert.rejects(signVideo('video/mp4', mp4, options('x'), async () => { throw new Error('declined') }), /declined/)
  await assert.rejects(signVideo('video/mp4', new Uint8Array(Buffer.from('not a video, whatever it says')), options('x'), walletSign))
  ok('a wrong signature, a refusal and a file that is not a video sign nothing')
}

main().then(() => console.log('\nall passed'), (e) => { console.error('\nFAILED:', e); process.exitCode = 1 })
