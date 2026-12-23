# Signing a video into the registry

Dec 23, 2026 · Built; not deployed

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
| Where the bytes go | Files up to 20 MB for now; 2 GB later. The upload stays in the registry's memory; the signed file waits in Cloud Storage |
| Who signs | The registry, end to end: the C2PA signing, the claim signature and the DIDComm sign-off all run in the registry, not in did-com-o-tron. The C2PA part is the local c2pa-rs, compiled to WebAssembly |
| Does the wallet check the assertion | Yes: it gets the `cawg.registry` assertion's bytes, shows the URLs from them, and checks they hash to what it signs. This needs a protocol addition (below). There are no live wallets, so the addition is required, with nothing kept for older wallets |
| Does the registry keep a list of signed files | No. Nothing about a signed file is kept once its download window closes. The file links to the registry; the registry doesn't link back |

## How it runs

- **C2PA** (`signer/`): a small Rust crate around the local c2pa-rs (0.93.0-dev), compiled to WebAssembly with `rust_native_crypto` and no OpenSSL. `sign` adds the assertions, makes the upload the parent ingredient (`c2pa.opened`), and awaits a JavaScript callback for the wallet's signature, which it verifies. c2pa-rs salts every assertion, so the crate rebuilds the assertion's exact bytes from the salt for the wallet to check. The commit it builds against is in `signer/C2PA_RS_REV`; the Docker build fetches that commit.
- **A worker thread for each file** (`signer/worker.mjs`): signing doesn't block the server, its memory is freed at the end, and a crash on a malformed file ends the worker, not the registry.
- **The sign-off** ([CAWG Sign-off 1.0](../../did-com-o-tron/docs/protocols/cawg-signoff-1.0.md), `direct` mode): `CawgSignoffRequester` from credo-cawg, which has the wallet's side too. It checks the challenge, the wallet's proof, that the `did:key` is the certificate's key, the chain to an accepted CAWG root, revocation, and the signature.
- **The agent** (`lib/signing/didcomm.ts`): a Credo agent in the registry's process. Wallets connect to it over a WebSocket at `/didcomm` and get their messages back on it. Next.js route handlers can't take WebSockets, so `server.mjs` runs Next.js and hands that path to the agent. didcomm-kit wasn't used: it works over HTTP, and only issues credentials and requests presentations.
- **Nothing in the database.** A signing, its upload and the agent's keys are in memory (`lib/signing/jobs.ts`). A restart ends it and the filmmaker starts again. So the registry runs as one instance.

```
browser ──upload──▶ registry (memory) ──request──▶ wallet
                                      ◀──consent (chain, proof)──
        c2pa-rs (WASM, worker) ──sign-request (+ assertion bytes)──▶ wallet
                                      ◀──signature──
        validate the file ──▶ Cloud Storage; ──ack (identity assertion)──▶ wallet
browser ◀──download (through the registry)
```

### Steps

1. **Upload.** The browser sends the file, with a frame of it as a thumbnail when it can play it. The registry checks the owner, the size, and that it is an MP4 or MOV.
2. **Invite.** It shows a single-use invitation as a QR code and a link, open for 10 minutes, and a four-digit code that the wallet shows as well. A filmmaker has one signing at a time.
3. **Sign off.** The `request` announces `c2pa.actions.v2` and `cawg.registry` with the role `cawg.creator`, and carries the registry assertion's content. The wallet answers with `consent`, then signs what the `sign-request` holds. The page says who signed off.
4. **Finish.** The registry validates the signed file: claim and identity trusted, the video's hash matching, no failures. Only then does it store it and send the `ack`.
5. **Clean up.** The original goes when signing ends, the signed file after 7 days by the bucket's lifecycle rule. Only the filmmaker who signed can download it.

At most 20 signings wait at once, and 3 files are signed at a time. WebAssembly signs in memory and tops out at 4 GB, so 2 GB files would need a native build of c2pa-rs that streams from file to file, in its own service, with uploads straight to storage.

### The claim-signing certificate

The registry gets a second certificate from the Utopia CA, for C2PA claim signing, beside the one that signs records. It has its own key, the C2PA claim-signing EKU, and the registry's origin as SAN. The deploy script keeps it in Secret Manager, like the issuer key. In development the registry makes its own, as it does for the issuer. **The Utopia CA doesn't issue this kind of certificate yet**, so signing video stays off in production (HTTP 503, everything else works) until the secret `film-registry-claim-certs` holds a chain.

## The protocol addition: the wallet checks the assertion

Before, a `request` listed each assertion's label with a summary the requester wrote, and a `sign-request` held only hashes, so the wallet had to trust the summary. The addition to CAWG Sign-off 1.0 (did-com-o-tron's `docs/protocols/cawg-signoff-1.0.md`):

- **`request`:** an announced assertion may carry `content`, its CBOR content as JSON, so the wallet shows the facts rather than the summary. For `cawg.registry` the wallet shows each registry URL.
- **`sign-request`:** for each announced assertion that had `content`, an attachment with the assertion's exact bytes: the bytes its hashed URI in `referenced_assertions` covers. They're sent here because the claim is only assembled once signing starts.
- **The wallet MUST** check that each attachment hashes to its reference, using the reference's `alg`, and that it decodes to the `content` the person approved. Otherwise it refuses with `…assertion-mismatch`.

There are no live wallets, so this is required rather than optional: a wallet MUST refuse a `request` that announces `cawg.registry` without `content`, and a `sign-request` without the attachment.

Done: the protocol document, and credo-cawg (0.2.0), both sides.

## Left to do

1. **Wallets:** Bifold needs credo-cawg 0.2.0 and a screen that shows the registry URLs (`registryUrls`). Open Wallet Tauri's `signoff.rs` and did-com-o-tron's test agent, both in Rust, need the assertion check. Until then they sign without it.
2. **The claim certificate** from the Utopia CA.
3. **Deploy**, then a real run with a wallet app. So far the wallet has been credo-cawg's, headless.
