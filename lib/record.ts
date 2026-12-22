// The registry's signed record of one film version: a W3C VC 2.0, secured as a VC-JWT (VC-JOSE-COSE).
//
// Header: alg EdDSA, typ vc+jwt, cty vc, kid (the did:web key) and x5c (the Utopia CA chain for that key).
// Payload: the credential itself. Its id is the version's URL, its subject the film's permanent URL.
import { CompactSign } from 'jose'

import { personUrl, RECORD_CONTEXT_URL, VC_V2_CONTEXT_URL, filmUrl, versionUrl } from './config'
import type { FilmData } from './db'
import { IssuerNotCertified, issuerIdentity } from './identity'

export const RECORD_MEDIA_TYPE = 'application/vc+jwt'

export function recordCredential(issuer: string, key: string, version: number, data: FilmData, validFrom: Date) {
  return {
    '@context': [VC_V2_CONTEXT_URL, RECORD_CONTEXT_URL],
    id: versionUrl(key, version),
    type: ['VerifiableCredential', 'FilmRecord'],
    issuer,
    validFrom: validFrom.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    credentialSubject: {
      id: filmUrl(key),
      type: 'Film',
      name: data.title,
      version,
      kind: data.kind,
      ...(data.year !== undefined ? { year: data.year } : {}),
      credit: data.credits.map((c) => ({
        type: 'Credit',
        section: c.section,
        job: c.job,
        contributor: {
          id: personUrl(c.personId),
          type: c.personKind === 'organization' ? 'Organization' : 'Person',
          name: c.personName,
        },
        creditStatus: c.status,
        ...(c.creditedAs ? { creditedAs: c.creditedAs } : {}),
        ...(c.character ? { character: c.character } : {}),
        ...(c.billingOrder !== undefined ? { billingOrder: c.billingOrder } : {}),
      })),
    },
  }
}

/** Signs the record for a version. Done once, when the version is saved: the stored JWT is the record. */
export async function signRecord(key: string, version: number, data: FilmData, validFrom: Date): Promise<string> {
  const id = await issuerIdentity()
  if (!id.x5c.length) throw new IssuerNotCertified()
  const credential = recordCredential(id.did, key, version, data, validFrom)
  return new CompactSign(new TextEncoder().encode(JSON.stringify(credential)))
    .setProtectedHeader({ alg: 'EdDSA', typ: 'vc+jwt', cty: 'vc', kid: id.kid, x5c: id.x5c })
    .sign(id.privateKey)
}

/** The cawg.registry assertion naming this registry entry, as a manifest would carry it. */
export function registryAssertion(key: string) {
  return { registries: [{ url: filmUrl(key) }] }
}
