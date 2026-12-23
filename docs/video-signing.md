# Signing a video into the registry (design)

Dec 23, 2026 · Proposed, not built

## What the filmmaker does

Under **My films**, a film's page gets **Sign a video file**:

1. Choose the file: an encode of the film (MP4 or MOV), up to 20 MB while this is a test (2 GB later). It may already carry a C2PA manifest, for example from the camera or the editing tool. That manifest becomes the parent ingredient.
2. The registry shows a QR code, a link and a four-digit code.
3. The filmmaker scans it. Their wallet shows what it is being asked to sign: the film, the registry URLs taken from the assertion itself, a thumbnail and the role. They approve.
4. The page follows each step live, then offers the signed file to download.

The signed file's manifest has:

- a `cawg.registry` assertion naming the film's URL (see [cawg-registry-assertion.md](cawg-registry-assertion.md));
- a CAWG identity assertion (`cawg.x509.cose`), signed by the filmmaker's wallet, that covers it;
- a claim signed with the registry's own claim-signing certificate, so validators see the registry as the claim generator.

Every re-encode signed this way carries the same URL.

## Decisions

| Question | Decision |
|---|---|
| Where the bytes go | Cloud Storage, files up to 20 MB for now; 2 GB later |
| Who signs | The registry, end to end: the C2PA signing, the claim signature and the DIDComm sign-off all run in the registry, not in did-com-o-tron. The C2PA part is the local c2pa-rs, compiled to WebAssembly |
| Does the wallet check the assertion | Yes: it gets the `cawg.registry` assertion's bytes, shows the URLs from them, and checks they hash to what it signs. This needs a protocol addition (below). There are no live wallets, so the addition is required, with nothing kept for older wallets |
| Does the registry keep a list of signed files | No. Nothing about a signed file is kept once its download window closes. The file links to the registry; the registry doesn't link back |

## How it runs in the registry

The parts already exist in Node:

- **C2PA:** the local c2pa-rs (`../c2pa-rs`, 0.93.0-dev), compiled to WebAssembly with `rust_native_crypto` and no OpenSSL, and called from Next.js on the server. A small Rust crate in the registry (`signer/`) wraps it with wasm-bindgen: `sign(format, bytes, manifest, claim chain, claim key, roles, walletSign)` and `read(format, bytes)`. It uses c2pa-rs's `Builder::sign_async` with an `AsyncIdentityAssertionSigner`, and an `AsyncCredentialHolder` whose `sign` awaits `walletSign`, a JavaScript async function that sends the `sign-request` to the wallet and resolves with its signature. MP4 and MOV get c2pa-rs's BMFF hard binding.
- **The spike** (Dec 22, scratch crate against the local checkout): a 10-minute, 19 MB MP4 (640×360) signed in 1.6 s, 1.5 s of which was a simulated wallet's wait, using 230 MB of memory in Node. The result had `c2pa.actions.v2`, `c2pa.hash.bmff.v3`, `cawg.registry` and `cawg.identity`, and the BMFF hash and every hashed URI matched. The two failures were expected: the claim certificate was a c2pa-rs test certificate (untrusted), and the stand-in wallet returned a bare Ed25519 signature rather than a COSE_Sign1.
- **Building it:** the local checkout is on a feature branch (`riff-spec-exclusions`), so the registry pins a c2pa-rs commit. Cloud Build can't see `../c2pa-rs`, so either the Docker build gets a Rust stage that fetches the pinned commit, or the built `.wasm` (about 7.7 MB) is committed with the commit it came from. The first is cleaner.
- **DIDComm v2:** `@utopia/didcomm-kit`, built on Credo, which the Utopia services already use. It handles invitations and the registry's `did:web` agent, and keeps exchange state in MongoDB, so a sign-off survives a restart or a scale to zero while the wallet takes its time.
- **The sign-off protocol:** [CAWG Sign-off 1.0](../../did-com-o-tron/docs/protocols/cawg-signoff-1.0.md), `direct` mode. credo-cawg already implements the wallet's side in TypeScript. The registry needs the requester's side, written to the protocol and making the same checks did-com-o-tron makes: the challenge, that the `did:key` is the certificate's key, the chain to an accepted CAWG root, the signature against the certificate, and validation of the signed file.

```
browser ──upload (through the app)──▶ Cloud Storage
registry: thumbnail frame, request ──DIDComm──▶ wallet
                                 ◀── consent (chain, proof)
c2pa-rs (WASM) sign_async ─ SignerPayload ─▶ sign-request (+ assertion bytes) ──▶ wallet
                                 ◀── signature
registry: verify, validate the file, ack ──▶ wallet
browser ◀── download (signed URL)
```

### Steps

1. **Upload.** At 20 MB the file fits under Cloud Run's 32 MiB request limit, so the browser uploads it to the registry, which checks the size and the MP4/MOV type and stores it in Cloud Storage. At 2 GB this changes to a signed upload URL straight to storage.
2. **Start.** Only the film's owner can start. The registry creates a sign job (film, version, stored object, state), takes a thumbnail frame, and makes a DIDComm invitation for the QR code.
3. **Sign-off.**
   - The `request` announces `c2pa.actions.v2` and `cawg.registry` with role `cawg.creator`, and carries the registry assertion's content.
   - The wallet answers with `consent`. The registry checks it, reads the file from storage into memory and starts signing.
   - When c2pa-rs calls back with the `SignerPayload`, the registry sends a `sign-request` with the assertion's bytes and waits for the `signature`. It verifies the signature and hands it back to c2pa-rs.
4. **Finish.** The registry validates the signed file (manifest, identity, hard binding, trust), uploads it to storage, sends `ack`, and gives the page a short-lived download URL.
5. **Clean up.** The original is deleted when signing ends. The signed file and the sign job go after 7 days, through a bucket lifecycle rule and a TTL index.

WebAssembly signs in memory, and a 32-bit WASM memory tops out at 4 GB, with the original and the signed copy both in it. That is fine at 20 MB (the spike used 230 MB in all). At 2 GB it isn't: then signing moves to a native build of c2pa-rs that streams from file to file, in its own service.

### The claim-signing certificate

The registry gets a second certificate from the Utopia CA, for C2PA claim signing, beside the one that signs records. It has its own key, the C2PA claim-signing EKU, and the registry's origin as SAN. The deploy script keeps it in Secret Manager, like the issuer key. In development the registry makes its own, as it does for the issuer.

## The protocol addition: the wallet checks the assertion

Today a `request` lists each assertion's label with a summary the requester wrote, and a `sign-request` holds only hashes, so the wallet has to trust the summary. The addition to CAWG Sign-off 1.0 (did-com-o-tron's `docs/protocols/cawg-signoff-1.0.md`):

- **`request`:** an announced assertion may carry `content`, its CBOR content as JSON, so the wallet shows the facts rather than the summary. For `cawg.registry` the wallet shows each registry URL.
- **`sign-request`:** for each announced assertion that had `content`, an attachment with the assertion's exact bytes: the bytes its hashed URI in `referenced_assertions` covers. They're sent here because the claim is only assembled once signing starts.
- **The wallet MUST** check that each attachment hashes to its reference, using the reference's `alg`, and that it decodes to the `content` the person approved. Otherwise it refuses with `…assertion-mismatch`.

There are no live wallets, so this is required rather than optional: a wallet MUST refuse a `request` that announces `cawg.registry` without `content`, and a `sign-request` without the attachment.

Who has to change:
- the protocol document;
- credo-cawg's checks, and through them Bifold;
- Open Wallet Tauri's `signoff.rs`;
- did-com-o-tron's test agent, so its tests cover the addition.

## Build order

1. **Protocol:** write the addition into CAWG Sign-off 1.0, with a worked example for `cawg.registry`.
2. **Registry, signing:** the `signer/` crate against the pinned c2pa-rs, built to WASM; sign MP4 and MOV with a `cawg.registry` assertion and a development claim certificate, and check the results with c2pa-rs validation. The original becomes the parent ingredient, with a `c2pa.opened` action. The first identity tests use a local stand-in for the wallet.
3. **Registry, sign-off:** the requester's side over didcomm-kit, tested against credo-cawg's wallet running headless, as Bifold's e2e does.
4. **Registry, page:** upload, the QR code, the live steps, the download.
5. **Wallets:** the assertion check in credo-cawg and Open Wallet Tauri.
6. **Deploy:** the Rust stage in the Docker build, the bucket (7-day lifecycle), the claim certificate, then a real run with Open Wallet Tauri.
