// The registry's DID document (did:web): the record-signing key, with its certificate chain as x5c.
import { issuerIdentity } from '@/lib/identity'

export async function GET() {
  const id = await issuerIdentity()
  return Response.json(id.didDocument, { headers: { 'content-type': 'application/did+json' } })
}
