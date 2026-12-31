# Utopia Film Registry

A registry of films in Utopia World. A filmmaker registers a film with its cast and crew and gets a permanent URL for it. The URL goes into the C2PA manifest of every encode of the film, in a [`cawg.registry` assertion](docs/cawg-registry-assertion.md). Anyone can download a signed record of any version of the entry.

Planned host: `https://film-registry.utopia-world.dev`. Everything here is for testing: never trust its records or certificates outside Utopia.

## How it works

1. **Register.** Sign in with [Utopia ID](https://id.utopia-world.dev) by showing your Citizen Card from a wallet, then enter the film's title, kind and year, then pick its cast and crew from the registry's people (or add new ones). Credits follow a 59-job vocabulary in four sections: cast, crew, companies, thanks.
2. **Reference.** The film gets a URL like `https://film-registry.utopia-world.dev/f/7Kq3xZpQ2m`. Its page shows the `cawg.registry` assertion to put in each manifest:

   ```json
   { "registries": [{ "url": "https://film-registry.utopia-world.dev/f/7Kq3xZpQ2m" }] }
   ```

   List the assertion in the CAWG identity assertion's `referenced_assertions` so the signer vouches for the link.
3. **Update.** Every save is a new version. The URL always resolves to the current one; earlier versions stay at `/f/{key}/v/{n}`.
4. **Download the record.** Each version has a signed record: a W3C VC 2.0, secured as a VC-JWT by the registry's did:web key, with the Utopia CA chain in `x5c`.

5. **Sign a video.** Under **My films**, choose **Sign a video file** and upload an MP4 or MOV of up to 20 MB. Scan the QR code with a wallet that holds a CAWG certificate, approve, and download the signed file. It carries the `cawg.registry` assertion, covered by an identity assertion from the wallet, in a manifest signed by the registry. See [docs/video-signing.md](docs/video-signing.md).

In this version the filmmaker's account asserts every credit. Contributors don't confirm their own credits yet.

## Signing in

Utopia ID is the only way in: no passwords, no sign-up form. The registry asks for the `openid` and `profile` scopes, so it gets a subject that only this registry sees and the citizen's name, and never the citizen number. The same citizen gets the same account whatever wallet they use. The Citizen Card has no email and Better Auth needs one, so each user gets `<sub>@id.utopia-world.dev`, marked unverified; nothing is ever sent to it. `/update-user` is off, so the name always comes from the card.

Utopia ID lists the registry in its `config/clients.json` as `utopia-film-registry`, with the redirect URI `https://film-registry.utopia-world.dev/api/auth/callback/utopia-id`.

## Run locally

Needs Node 22 or later and Docker. `credo-cawg` is a private package on GitHub Packages, so `npm install` needs a GitHub token with `read:packages` in `NODE_AUTH_TOKEN`. The signer needs Rust with the `wasm32-unknown-unknown` target, [wasm-pack](https://github.com/rustwasm/wasm-pack), and a c2pa-rs checkout beside this one (`../c2pa-rs`) at the commit in `signer/C2PA_RS_REV`.

```bash
npm install
npm run build:signer   # c2pa-rs as WebAssembly, into signer/pkg; only for signing video
npm run db      # MongoDB 8 on 127.0.0.1:27033
npm run dev:fakes   # http://localhost:3300, with the fake login
```

`npm run dev:fakes` sets `FAKE_LOGIN`, which adds an email-and-password form below the Utopia ID button so you can work without a wallet. Anyone can be anyone with it, so the registry refuses to start with it in production or with `PUBLIC_URL` off localhost.

To sign in with a real Utopia ID locally, run utopia-id on port 4102 with a client list that has `utopia-film-registry` and the redirect URI `http://localhost:3300/api/auth/callback/utopia-id` (its `npm run dev:fakes` gives a fake wallet page), put the shared secret in `.env.local` as `UTOPIA_ID_CLIENT_SECRET`, and use `npm run dev`.

On first start the registry makes a development issuer key, a throwaway development CA and a certificate for the key, all in `data/` (git-ignored). Load `data/dev-ca.pem` as a trust anchor to verify development records.

With the app running:

```bash
npm run test:e2e    # needs dev:fakes: signs in, registers and edits a film, verifies the records
npm run test:sign   # needs dev:fakes and build:signer: signs videos, with a headless wallet
npm run test:signer # the signer alone, without a server
npm run typecheck
```

To try the sign page by hand without a wallet app, copy its invitation link and run `npm run wallet -- '<link>'` (add `--decline` to refuse). That wallet holds a certificate from the development CAWG root in `data/`, which a development registry accepts beside the Utopia root.

The end-to-end test checks each record's signature against its `x5c` leaf, the chain to the development CA, the leaf's SAN URI and documentSigning EKU, the key in the DID document, and the credential against the published context and SHACL shape (with the contexts pinned, never fetched). It also checks that bad input, signed-out writes and edits to someone else's film are refused, and, when a Utopia ID answers at `UTOPIA_ID_ISSUER`, that signing in starts at its `/authorize` with PKCE and only `openid profile`.

## Configuration

| Variable | Default | |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:3300` | The registry's origin. Film URLs, the issuer DID and the certificate SAN come from it |
| `MONGODB_URI` | `mongodb://127.0.0.1:27033/film-registry` | Works with Firestore's MongoDB compatibility, as AUTRA uses |
| `BETTER_AUTH_SECRET` | development value | Required in production |
| `UTOPIA_ID_ISSUER` | `http://localhost:4102` | `https://id.utopia-world.dev` in production |
| `UTOPIA_ID_CLIENT_ID` | `utopia-film-registry` | |
| `UTOPIA_ID_CLIENT_SECRET` | none | Shared with Utopia ID as `CLIENT_SECRET_UTOPIA_FILM_REGISTRY`, 32+ characters. Required in production |
| `FAKE_LOGIN` | off | Localhost and development only: email-and-password sign-in as anyone, for tests |
| `ISSUER_KEY` | none | Ed25519 private key, PKCS#8 PEM. Required in production |
| `ISSUER_CERTS` | none | The key's certificate chain from the Utopia CA, PEM, leaf first. The leaf needs SAN URI `https://<host>/` and EKU documentSigning. Without it the registry starts and serves its DID document (for the CA's did-web proofing) but refuses to save films |
| `PUBLISHED_KEYS` | none | Every public key the registry has had, and the next one, as a JWKS: the DID document lists them all, so old records still verify after a renewal. `ISSUER_KEY` must be one of them. Without it, only `ISSUER_KEY` is listed, as `#key-1` |
| `CLAIM_KEY`, `CLAIM_CERTS` | none | The Ed25519 key that signs C2PA claims, and its chain (PEM, leaf first, root last; the leaf has the C2PA claim-signing EKU). Development makes its own. Without them in production, everything but signing video works |
| `CAWG_ROOTS` | `config/cawg-roots.pem` | The CAWG roots that a wallet's certificate may lead to: the Utopia CAWG Identity Root |
| `SIGNED_VIDEOS_BUCKET` | none | The Cloud Storage bucket signed videos wait in. Development uses `data/signed-videos` |
| `DATA_DIR` | `./data` | Where development keys and certificates are kept |

## URLs

| | |
|---|---|
| `/f/{key}` | The film. HTML for a browser; JSON with `Accept: application/json` |
| `/f/{key}/v/{n}` | Version `n`, HTML or JSON |
| `/f/{key}/record`, `/f/{key}/v/{n}/record` | The signed record (`application/vc+jwt`). Add `?download=1` to save it as a file |
| `/p/{key}` | A person or organization, and the films crediting them |
| `/.well-known/did.json` | The registry's DID document |
| `/contexts/FilmRecord/v1.jsonld`, `/shapes/FilmRecord/v1.ttl` | The record's JSON-LD context and SHACL shape. Their identifiers are fixed at `https://film-registry.utopia-world.dev/…` in every environment |
| `/login` | Sign in with Utopia ID |
| `/api/films`, `/api/films/{key}`, `/api/people` | The signed-in user's API |
| `/didcomm` | The WebSocket wallets sign off over (DIDComm v2). Open only while someone is signing |
| `/health` | Health check |

## The record

```json
{
  "@context": ["https://www.w3.org/ns/credentials/v2", "https://film-registry.utopia-world.dev/contexts/FilmRecord/v1.jsonld"],
  "id": "https://film-registry.utopia-world.dev/f/7Kq3xZpQ2m/v/2",
  "type": ["VerifiableCredential", "FilmRecord"],
  "issuer": "did:web:film-registry.utopia-world.dev",
  "validFrom": "2026-12-22T13:28:00Z",
  "credentialSubject": {
    "id": "https://film-registry.utopia-world.dev/f/7Kq3xZpQ2m",
    "type": "Film",
    "name": "Salt Harbour",
    "version": 2,
    "kind": "feature",
    "year": 2026,
    "credit": [
      {
        "type": "Credit",
        "section": "cast",
        "job": "actor",
        "contributor": { "id": "https://film-registry.utopia-world.dev/p/PV9g5Ahxbt", "type": "Person", "name": "Ren Stone" },
        "creditStatus": "credited",
        "character": "Harbourmaster",
        "billingOrder": 1
      }
    ]
  }
}
```

A version's record is signed once, when the version is saved, and served unchanged after that.

### Checking it with credential-verifying-service

Add a `FilmRecord` credential type to the verifier's config, with the context and shape files from `vocab/` and their SHA-256 digests:

| File | SHA-256 |
|---|---|
| `vocab/FilmRecord-v1.jsonld` | `e944ff81192497f4f2e620a1ccdabadb4372ad066ab998833a366e9e58efa5dc` |
| `vocab/FilmRecord-v1.ttl` | `c600a380236fb181522953ea282e4d107e92f39a32ff8bb218c3f9a7e1bfcbd3` |
| `vocab/credentials-v2.jsonld` | `59955ced6697d61e03f2b2556febe5308ab16842846f5b586d7f1f7adec92734` (the W3C VC v2 context) |

Against a local registry, the identify, proof, SHACL, trust list and validity stages pass. Authorization stays indeterminate until a TRQP registry grants the film registry the right to issue `https://film-registry.utopia-world.dev/credentials/FilmRecord/v1`.

## Not in this version

- Signing files over 20 MB, and more than one server instance: a signing lives in one process's memory.
- Contributors confirming their own credits.
- A TRQP grant for the registry, and its entry in Utopia's trusted registry list.
- A claim-signing certificate from the Utopia CA, which the deployed registry needs before it can sign video.
- Merging duplicate people or films.

## Layout

```
app/          Next.js pages and route handlers
lib/          database, auth, issuer identity, record signing, film logic, job vocabulary
lib/signing/  signing video: jobs, the DIDComm agent, certificates, the signer's worker threads, storage
signer/       the Rust crate that wraps c2pa-rs for WebAssembly, and the worker that runs it
config/       the CAWG roots
server.mjs    the server: Next.js, and the WebSocket at /didcomm
vocab/        the FilmRecord v1 context and shape, and a pinned copy of the W3C VC v2 context
scripts/      the tests, and a headless wallet
docs/         the cawg.registry assertion draft; docs/drafts/ holds the earlier SQL and SHACL drafts
```

## Licence

Apache-2.0: see [LICENSE](LICENSE).
