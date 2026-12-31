// Without a server or a database: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { didDocumentFor } from '../lib/identity'

test('the DID document has every published key, and says which is ours', () => {
  const did = 'did:web:film-registry.utopia-world.dev'
  const [old, own, next] = ['b2xk', 'b3du', 'bmV4dA'].map((x) => ({ kty: 'OKP' as const, crv: 'Ed25519' as const, x }))
  const alone = didDocumentFor(did, own!, ['certificate'])
  assert.equal(alone.kid, `${did}#key-1`)
  assert.deepEqual(alone.didDocument.assertionMethod, [`${did}#key-1`])

  const keys = [{ kid: 'key-1', ...old, x5c: ['old certificate'] }, { kid: 'key-2', ...own }, { kid: 'key-3', ...next, d: 'private' }]
  const { kid, didDocument } = didDocumentFor(did, own!, ['certificate'], JSON.stringify({ keys }))
  assert.equal(kid, `${did}#key-2`)
  assert.deepEqual(didDocument.assertionMethod, [1, 2, 3].map((n) => `${did}#key-${n}`))
  assert.deepEqual(
    didDocument.verificationMethod.map((m) => m.publicKeyJwk),
    [{ ...old, x5c: ['old certificate'] }, { ...own, x5c: ['certificate'] }, next],
  )
  // Never sign with a key that nobody can find, nor list two under one name
  assert.throws(() => didDocumentFor(did, own!, [], JSON.stringify({ keys: [keys[0]] })), /not in PUBLISHED_KEYS/)
  assert.throws(() => didDocumentFor(did, own!, [], JSON.stringify({ keys: [keys[0], { ...keys[1], kid: 'key-1' }] })), /same kid/)
})
