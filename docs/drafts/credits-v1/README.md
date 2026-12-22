# Film credit credentials v1

Local draft of a CAWG governance profile. Each issuer attests that one contributor performed one job on one film, optionally limited to one edition. The subject URI identifies the **credit**. The contributor URI identifies the person. Use separate credits for multiple characters or jobs and new credential IDs for independent attestations or corrections. No ownership, employment terms or rights are implied.

| Authorized resource | Examples | Allowed jobs |
|---|---|---|
| [CastCredit v1](cast.jsonld) | Ren Stone as Mara, [French voice performance](voice.jsonld) | Five cast codes |
| [CrewCredit v1](crew.jsonld) | K. Vale directing, [uncredited camera operator](camera.jsonld) | Fifty crew codes |

[Definitions](definitions.json) bind each type to the governing authority, [context](context.jsonld), [SHACL graph](shapes.ttl) and its own root shape. The job lists freeze the registry vocabulary for v1. Company and acknowledgment entries are excluded. A new job outside this snapshot requires a new profile version. Never silently change a published version.

## Subject fields

| Term | Cardinality | Registry meaning |
|---|---|---|
| id, type | One each | credit.id and FilmCredit |
| film, contributor | One IRI each | film_credits.film_id and party_id |
| edition | Zero or one IRI | edition_id. Omit for film-wide contributions |
| job | One string | credit_job.code. Derive department and section from this code |
| creditStatus | One string | credited, uncredited or unknown. This describes screen credit, independent of VC revocation |
| creditedAs, billingOrder | Each optional | Printed name and positive integer position. Both forbidden for uncredited work |
| characterName | Optional for cast only | One character per contribution. Narrators can omit it |
| printedJob, unitName, languageTag | Each optional | Original job wording, production unit, BCP 47 language tag |

Check the edition belongs to the stated film, the party and credit IDs resolve correctly, and language tags are valid during ingestion. SHACL alone cannot establish these relationships. When persisting edition-specific rows, store only edition_id in credit and derive film_id via film_credits. Preserve the submitted VC and record sourced claims against the credit URI. Keep competing assertions separate until editorial review.

## Verification under the proposed framework

1. Start with a trusted authority and authenticated definition. Verify resource digests before expansion. Replace example namespaces, regenerate digests and authenticate the manifest before publication. The local digest list assumes a trusted checkout. It cannot authenticate itself.
2. Verify the original secured VC and applicable CAWG identity and C2PA asset bindings. Enforce the expected contexts and reject unexpected input terms before expansion. SHACL closes the subject graph but JSON-LD processing can omit unknown JSON keys. Explicitly target the credential ID with the selected root shape even when the expected type is absent.
3. Use trusted issuance evidence for the historical TRQP query. For illustration, given independently established issuance at the time below, the cast query would be

```json
{
  "entity_id": "did:web:issuer.example",
  "authority_id": "did:web:film.example",
  "action": "issue",
  "resource": "https://film.example/credentials/CastCredit/v1",
  "context": {"time": "2026-05-01T12:00:00Z"}
}
```

   For crew, query the CrewCredit/v1 resource separately. Confirm film-specific authority under local policy. Missing historical evidence stays indeterminate. A release date or validFrom alone cannot establish issuance. Check credential validity and individual revocation separately.
4. Record conformance, proof, authorization, validity, status, binding and editorial outcomes separately in evaluation. A passing shape alone never authorizes publication.

## Reproduce the tests

From the registry root with pySHACL installed and the W3C context downloaded as described in the parent README, run

```sh
.venv/bin/python credits-v1/test_credits.py vc-v2.json
```

The offline suite verifies digests, compares four unsigned examples with the SQLite fixtures, tries every job against both types and exercises malformed credentials. It is a conformance test harness for known fixtures. It does not process untrusted submissions, sign credentials or contact trust registries.
