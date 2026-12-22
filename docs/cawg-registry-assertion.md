# The `cawg.registry` assertion (draft)

Dec 22, 2026 · Draft for discussion, proposed for the CAWG specifications · Utopia Film Registry is the first implementation

## Purpose

A `cawg.registry` assertion links an asset to one or more entries in public registries: a film registry, a music registry, a catalogue of works. Each entry describes the work the asset belongs to, such as its title, cast and crew, and can change after the asset is published.

The assertion carries only the entries' URLs. That has two effects:

1. **Manifests stay small.** Credits for a feature film can run to hundreds of lines. Every encode of the film carries one URL per registry instead.
2. **Every rendition shares one identity.** Each re-encode, trailer cut or broadcast version has its own manifest, and every one of them carries the same `cawg.registry` URLs. The URL identifies the work, not the bytes of a file.

## Label

`cawg.registry`

## Content

The assertion is a CBOR map. Shown here as JSON:

```json
{
  "registries": [
    { "url": "https://film-registry.utopia-world.dev/f/7Kq3xZpQ2m" },
    { "url": "https://music-registry.example/works/AB12CD34" }
  ]
}
```

```cddl
cawg-registry-map = {
  "registries": [1* registry-entry-map],
}

registry-entry-map = {
  "url": tstr,          ; an absolute https URL naming one registry entry
  * tstr => any,        ; reserved for later versions of this assertion
}
```

| Field | Required | Meaning |
|---|---|---|
| `registries` | Yes | One or more registry entries for the work. Order carries no meaning. |
| `registries[].url` | Yes | The entry's permanent URL. Must be an absolute `https` URL. |

A claim generator should not list the same URL twice. A validator ignores fields of a registry entry that it doesn't understand, so later versions can add fields (a registry identifier, an entry type) without breaking existing validators.

## Binding to the signer

On its own, a `cawg.registry` assertion is a statement by the claim generator. To have a named person or organization vouch for the link, the CAWG identity assertion (`cawg.identity`) lists the `cawg.registry` assertion in its `referenced_assertions`, as it does for any assertion its signer stands behind:

```json
{
  "signer_payload": {
    "referenced_assertions": [
      { "url": "self#jumbf=c2pa.assertions/c2pa.hash.data", "hash": "…" },
      { "url": "self#jumbf=c2pa.assertions/cawg.registry", "hash": "…" }
    ],
    "sig_type": "cawg.x509.cose"
  },
  "signature": "…"
}
```

The identity assertion then says that this signer claims this asset belongs to these registry entries. It says nothing about what the entries contain: that is the registry's statement.

## What a registry entry URL must do

- **Stay permanent.** The URL is never reassigned to another work. A registry that merges duplicate entries redirects the retired URL to the surviving one.
- **Resolve to the current entry.** Requested with `Accept: text/html`, it returns a page for people. Requested with `Accept: application/json`, it returns the entry as JSON.
- **Keep earlier versions.** An entry changes over time. A registry should keep each saved version at its own URL, so that what the entry said at a given time can still be read.
- **Offer a signed record (recommended).** A registry should let anyone download a signed record of any version, so that the entry's contents can be checked without trusting the network path or the registry's current state. The Utopia Film Registry issues a W3C Verifiable Credential secured as a VC-JWT. See [the profile below](#utopia-film-registry-profile).

## Validation

A validator that understands `cawg.registry`:

1. Checks the assertion's structure: `registries` is a non-empty array, and each `url` is an absolute `https` URL.
2. Reports whether a valid CAWG identity assertion references it, and who signed that identity assertion.
3. May dereference each URL, and may fetch and verify a signed record. A failure here never makes the manifest invalid. It is reported separately: the registry may be offline, or may have changed the entry since.

Whether to trust a registry is a separate decision. The validator makes it with the same tools as any other credential issuer: the record's signing certificate on a trust list, and the registry's authorization from its governing authority over TRQP.

## Security and privacy considerations

- **Entries change.** A manifest can't pin what an entry says, and doesn't try to. A party relying on an entry's contents at a point in time should keep the signed record of the version current at that time.
- **The link is a claim, not proof of membership.** Anyone can put any registry URL in a manifest. The registry may list the asset's encodes or its signers to confirm the link from its side. This draft doesn't define that.
- **Several registries can disagree.** A work can be in several registries that say different things. A validator presents each one separately.
- **Fetching a URL reveals interest.** Dereferencing an entry tells the registry that someone is looking at the asset. Validators should fetch only when the user asks, or through a cache.
- **Personal data.** Registries publish names of cast and crew. A registry should publish only what the contributors' credits already make public, and should let people correct their own entries.

## Utopia Film Registry profile

| | |
|---|---|
| Entry URL | `https://film-registry.utopia-world.dev/f/{key}`, where `key` is 10 random base58 characters |
| Version URL | `…/f/{key}/v/{n}`, starting at 1 |
| Signed record | `…/f/{key}/record` (current version) and `…/f/{key}/v/{n}/record`, media type `application/vc+jwt` |
| Record format | W3C VC 2.0 as a VC-JWT: header `alg` EdDSA, `typ` `vc+jwt`, `cty` `vc`, `kid` the registry's did:web key, `x5c` its Utopia CA chain |
| Credential | `type` `["VerifiableCredential", "FilmRecord"]`. `id` is the version URL; `credentialSubject.id` is the entry URL |
| Context | `https://film-registry.utopia-world.dev/contexts/FilmRecord/v1.jsonld` |
| Shape | `https://film-registry.utopia-world.dev/shapes/FilmRecord/v1.ttl`, root `…/vocab/FilmRecord/v1#FilmRecordShape` |
| Issuer | `did:web:film-registry.utopia-world.dev` |
