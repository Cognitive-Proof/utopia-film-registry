//! Signs an asset for the Utopia Film Registry, in WebAssembly (`wasm-pack build --target nodejs`).
//!
//! The manifest is an edit of the upload (the upload becomes the parent ingredient, with `c2pa.opened`). It carries
//! the assertions given in the manifest definition (`cawg.registry`) and one CAWG identity assertion
//! (`cawg.x509.cose`) that references the announced labels and the hard binding. Its signature is the wallet's:
//! c2pa-rs builds the signer payload, this crate builds the COSE `Sig_structure` and hands it, with the bytes of each
//! checked assertion (CAWG Sign-off 1.0, "Checked assertions"), to an async JavaScript function that asks the wallet.
//! The claim is signed with the registry's own key.
use std::{collections::BTreeMap, io::Cursor};

use async_trait::async_trait;
use c2pa::identity::builder::{AsyncCredentialHolder, AsyncIdentityAssertionBuilder, AsyncIdentityAssertionSigner, IdentityBuilderError};
use c2pa::identity::SignerPayload;
use c2pa::{Builder, BuilderIntent, Context, Reader, SigningAlg};
use coset::{iana, CborSerializable, CoseSign1, HeaderBuilder, SignatureContext, TaggedCborSerializable};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use sha2::{Digest, Sha256};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::JsFuture;

const X5CHAIN: i64 = 33;
const CBOR_ASSERTION_UUID: [u8; 16] = [0x63, 0x62, 0x6F, 0x72, 0x00, 0x11, 0x00, 0x10, 0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71];

fn err(e: impl std::fmt::Display) -> IdentityBuilderError {
    IdentityBuilderError::SignerError(e.to_string())
}

/// The payload of a CBOR assertion's JUMBF superbox: what the claim hashes for it (`calc_assertion_box_hash`).
pub fn cbor_assertion_box_payload(label: &str, cbor: &[u8], salt: Option<&[u8]>) -> Vec<u8> {
    let mut jumd = Vec::new();
    jumd.extend_from_slice(&CBOR_ASSERTION_UUID);
    jumd.push(if salt.is_some() { 0x13 } else { 0x03 }); // requestable + label (+ private)
    jumd.extend_from_slice(label.as_bytes());
    jumd.push(0);
    if let Some(salt) = salt {
        put_box(&mut jumd, b"c2sh", salt);
    }
    let mut out = Vec::new();
    put_box(&mut out, b"jumd", &jumd);
    put_box(&mut out, b"cbor", cbor);
    out
}

fn put_box(out: &mut Vec<u8>, kind: &[u8; 4], payload: &[u8]) {
    out.extend_from_slice(&((payload.len() + 8) as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(payload);
}

/// The wallet, as an async JavaScript function: `(toBeSigned, checked) => Promise<Uint8Array>`, where `checked` maps
/// each checked assertion's label to its bytes and the result is the 64-byte Ed25519 signature.
struct WalletHolder {
    wallet_sign: js_sys::Function,
    chain: Vec<Vec<u8>>,
    leaf_key: VerifyingKey,
    /// Checked assertions: label → CBOR content, as put in the manifest.
    checked: BTreeMap<String, Vec<u8>>,
}

impl WalletHolder {
    fn protected(&self) -> coset::Header {
        let chain = if self.chain.len() == 1 {
            coset::cbor::Value::Bytes(self.chain[0].clone())
        } else {
            coset::cbor::Value::Array(self.chain.iter().cloned().map(coset::cbor::Value::Bytes).collect())
        };
        HeaderBuilder::new().algorithm(iana::Algorithm::EdDSA).value(X5CHAIN, chain).build()
    }

    /// Each checked assertion's bytes, rebuilt from the salt c2pa-rs used and checked against its reference.
    fn checked_bytes(&self, payload: &SignerPayload) -> Result<js_sys::Object, IdentityBuilderError> {
        let out = js_sys::Object::new();
        for (label, cbor) in &self.checked {
            let suffix = format!("c2pa.assertions/{label}");
            let reference = payload
                .referenced_assertions
                .iter()
                .find(|r| r.url().ends_with(&suffix))
                .ok_or_else(|| err(format!("{label} is not referenced by the identity assertion")))?;
            let bytes = cbor_assertion_box_payload(label, cbor, reference.salt().as_deref());
            if reference.alg().is_some_and(|alg| alg != "sha256") {
                return Err(err(format!("{label}: unexpected hash algorithm")));
            }
            if Sha256::digest(&bytes).as_slice() != reference.hash().as_slice() {
                return Err(err(format!("{label}: the rebuilt assertion does not match its hash")));
            }
            js_sys::Reflect::set(&out, &JsValue::from_str(label), &js_sys::Uint8Array::from(&bytes[..])).map_err(|e| err(format!("{e:?}")))?;
        }
        Ok(out)
    }
}

#[async_trait(?Send)]
impl AsyncCredentialHolder for WalletHolder {
    fn sig_type(&self) -> &'static str {
        "cawg.x509.cose"
    }

    fn reserve_size(&self) -> usize {
        self.chain.iter().map(Vec::len).sum::<usize>() + 512
    }

    async fn sign(&self, payload: &SignerPayload) -> Result<Vec<u8>, IdentityBuilderError> {
        let payload_cbor = c2pa_cbor::to_vec(payload).map_err(|e| IdentityBuilderError::CborGenerationError(e.to_string()))?;
        let protected = coset::ProtectedHeader { original_data: None, header: self.protected() };
        let protected_bytes = protected.clone().header.to_vec().map_err(err)?;
        let protected = coset::ProtectedHeader { original_data: Some(protected_bytes), header: protected.header };
        let to_be_signed = coset::sig_structure_data(SignatureContext::CoseSign1, protected.clone(), None, b"", &payload_cbor);
        let checked = self.checked_bytes(payload)?;

        let promise: js_sys::Promise = self
            .wallet_sign
            .call2(&JsValue::NULL, &js_sys::Uint8Array::from(&to_be_signed[..]), &checked)
            .map_err(|e| err(format!("{e:?}")))?
            .dyn_into()
            .map_err(|_| err("walletSign must return a Promise"))?;
        let returned = JsFuture::from(promise).await.map_err(|e| err(js_text(&e)))?;
        let signature: [u8; 64] = js_sys::Uint8Array::new(&returned)
            .to_vec()
            .try_into()
            .map_err(|_| err("the wallet's signature is not 64 bytes"))?;
        self.leaf_key
            .verify(&to_be_signed, &Signature::from_bytes(&signature))
            .map_err(|_| err("the wallet's signature does not verify with its certificate's key"))?;

        let sign1 = CoseSign1 { protected, unprotected: Default::default(), payload: None, signature: signature.to_vec() };
        sign1.to_tagged_vec().map_err(err)
    }
}

fn js_text(e: &JsValue) -> String {
    e.as_string()
        .or_else(|| js_sys::Reflect::get(e, &JsValue::from_str("message")).ok().and_then(|m| m.as_string()))
        .unwrap_or_else(|| format!("{e:?}"))
}

fn der_chain(pem_text: &str) -> Result<Vec<Vec<u8>>, JsError> {
    let chain: Vec<Vec<u8>> = pem::parse_many(pem_text)?.into_iter().map(|p| p.into_contents()).collect();
    if chain.is_empty() {
        return Err(JsError::new("no certificates in the PEM"));
    }
    Ok(chain)
}

fn context(settings_json: &str) -> Result<Context, JsError> {
    let context = Context::new();
    Ok(if settings_json.trim().is_empty() { context } else { context.with_settings(settings_json)? })
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignOptions {
    /// The manifest definition (JSON): title, claim_generator_info, assertions (with `cawg.registry`).
    manifest: serde_json::Value,
    /// The registry's claim certificate chain (PEM, leaf first) and its Ed25519 key (PKCS#8 PEM).
    claim_chain_pem: String,
    claim_key_pem: String,
    /// The wallet's chain, DER (base64), leaf first, and its leaf key (32 bytes, base64).
    wallet_chain: Vec<String>,
    wallet_key: String,
    /// The labels announced in the Sign-off request (the hard binding is added by c2pa-rs).
    referenced: Vec<String>,
    roles: Vec<String>,
    /// Labels whose bytes go to the wallet (announced with `content`). Their content is taken from `manifest`.
    checked: Vec<String>,
    /// c2pa-rs settings (JSON), e.g. trust anchors. Optional.
    #[serde(default)]
    settings: String,
}

fn b64(s: &str) -> Result<Vec<u8>, JsError> {
    base64_lenient::decode(s).map_err(|e| JsError::new(&format!("base64: {e}")))
}

mod base64_lenient {
    // Standard or URL-safe base64, with or without padding.
    pub fn decode(s: &str) -> Result<Vec<u8>, String> {
        let s: String = s.chars().filter(|c| !c.is_whitespace() && *c != '=').map(|c| match c { '-' => '+', '_' => '/', c => c }).collect();
        let mut out = Vec::with_capacity(s.len() * 3 / 4);
        let (mut acc, mut bits) = (0u32, 0u32);
        for c in s.bytes() {
            let v = match c {
                b'A'..=b'Z' => c - b'A',
                b'a'..=b'z' => c - b'a' + 26,
                b'0'..=b'9' => c - b'0' + 52,
                b'+' => 62,
                b'/' => 63,
                _ => return Err(format!("bad character {:?}", c as char)),
            } as u32;
            acc = (acc << 6) | v;
            bits += 6;
            if bits >= 8 {
                bits -= 8;
                out.push((acc >> bits) as u8);
            }
        }
        Ok(out)
    }
}

/// Signs `asset`. `options` is a JSON string (see `SignOptions`); `wallet_sign` is the wallet (see `WalletHolder`).
#[wasm_bindgen]
pub async fn sign(format: String, asset: Vec<u8>, options: String, wallet_sign: js_sys::Function) -> Result<Vec<u8>, JsError> {
    let o: SignOptions = serde_json::from_str(&options)?;

    let mut checked = BTreeMap::new();
    for label in &o.checked {
        if !o.referenced.contains(label) {
            return Err(JsError::new(&format!("{label} is checked but not announced")));
        }
        let content = o.manifest["assertions"]
            .as_array()
            .and_then(|a| a.iter().find(|x| x["label"] == label.as_str()))
            .map(|x| x["data"].clone())
            .ok_or_else(|| JsError::new(&format!("{label} is checked but not in the manifest")))?;
        checked.insert(label.clone(), c2pa_cbor::to_vec(&content).map_err(|e| JsError::new(&e.to_string()))?);
    }

    let wallet_key: [u8; 32] = b64(&o.wallet_key)?.try_into().map_err(|_| JsError::new("the wallet key is not 32 bytes"))?;
    let holder = WalletHolder {
        wallet_sign,
        chain: o.wallet_chain.iter().map(|c| b64(c)).collect::<Result<_, _>>()?,
        leaf_key: VerifyingKey::from_bytes(&wallet_key).map_err(|e| JsError::new(&format!("wallet key: {e}")))?,
        checked,
    };

    let claim_key = c2pa_raw_crypto::signer_from_private_key(o.claim_key_pem.as_bytes(), SigningAlg::Ed25519)
        .map_err(|e| JsError::new(&format!("claim key: {e}")))?;
    let mut signer = AsyncIdentityAssertionSigner::new(claim_key, der_chain(&o.claim_chain_pem)?);
    let mut identity = AsyncIdentityAssertionBuilder::for_credential_holder(holder);
    identity.add_referenced_assertions(&o.referenced.iter().map(String::as_str).collect::<Vec<_>>());
    if !o.roles.is_empty() {
        identity.add_roles(&o.roles.iter().map(String::as_str).collect::<Vec<_>>());
    }
    signer.add_identity_assertion(identity);

    let mut builder = Builder::from_context(context(&o.settings)?).with_definition(o.manifest.to_string().as_str())?;
    builder.set_intent(BuilderIntent::Edit);
    let mut source = Cursor::new(asset);
    // The upload is the parent, under its own name; the Edit intent ties the `c2pa.opened` action to it.
    let parent = serde_json::json!({ "title": o.manifest["title"].as_str().unwrap_or("upload"), "relationship": "parentOf" });
    builder.add_ingredient_from_stream_async(parent.to_string(), &format, &mut source).await?;
    source.set_position(0);
    let mut dest = Cursor::new(Vec::new());
    builder.sign_async(&signer, &format, &mut source, &mut dest).await?;
    Ok(dest.into_inner())
}

/// The manifest store as JSON, with its validation results, under `settings` (JSON, optional).
#[wasm_bindgen]
pub fn read(format: String, asset: Vec<u8>, settings: String) -> Result<String, JsError> {
    Ok(Reader::from_context(context(&settings)?).with_stream(&format, Cursor::new(asset))?.json())
}

/// The active manifest's `cawg.identity` assertion as CBOR, for the Sign-off `ack` (the wallet confirms it is what it
/// signed). c2pa-rs gives it decoded, so it is encoded again; the wallet compares maps whatever their key order.
#[wasm_bindgen(js_name = identityAssertion)]
pub fn identity_assertion(format: String, asset: Vec<u8>) -> Result<Vec<u8>, JsError> {
    use coset::cbor::Value as Cbor;
    let reader = Reader::from_context(Context::new()).with_stream(&format, Cursor::new(asset))?;
    let active = reader.active_label().ok_or_else(|| JsError::new("no active manifest"))?.to_string();
    let detailed: serde_json::Value = serde_json::from_str(&reader.detailed_json())?;
    let a = &detailed["manifests"][&active]["assertion_store"]["cawg.identity"];
    let text = |v: &serde_json::Value| v.as_str().map(|s| Cbor::Text(s.into())).ok_or_else(|| JsError::new("cawg.identity: expected text"));
    let key = |k: &str| Cbor::Text(k.into());
    let p = &a["signer_payload"];
    let mut refs = Vec::new();
    for r in p["referenced_assertions"].as_array().ok_or_else(|| JsError::new("no cawg.identity assertion"))? {
        let mut m = vec![(key("url"), text(&r["url"])?)];
        if let Some(alg) = r["alg"].as_str() {
            m.push((key("alg"), Cbor::Text(alg.into())));
        }
        m.push((key("hash"), Cbor::Bytes(json_bytes(&r["hash"])?)));
        refs.push(Cbor::Map(m));
    }
    let mut payload = vec![(key("referenced_assertions"), Cbor::Array(refs)), (key("sig_type"), text(&p["sig_type"])?)];
    if let Some(roles) = p["role"].as_array() {
        payload.push((key("role"), Cbor::Array(roles.iter().map(text).collect::<Result<_, _>>()?)));
    }
    let mut assertion = vec![
        (key("signer_payload"), Cbor::Map(payload)),
        (key("signature"), Cbor::Bytes(json_bytes(&a["signature"])?)),
        (key("pad1"), Cbor::Bytes(json_bytes(&a["pad1"])?)),
    ];
    if !a["pad2"].is_null() {
        assertion.push((key("pad2"), Cbor::Bytes(json_bytes(&a["pad2"])?)));
    }
    Cbor::Map(assertion).to_vec().map_err(|e| JsError::new(&e.to_string()))
}

/// Bytes in c2pa-rs's detailed JSON: `b64'<base64>'`, or a list of numbers.
fn json_bytes(v: &serde_json::Value) -> Result<Vec<u8>, JsError> {
    match v {
        serde_json::Value::String(s) => b64(s.strip_prefix("b64'").and_then(|s| s.strip_suffix('\'')).unwrap_or(s)),
        serde_json::Value::Array(a) => a
            .iter()
            .map(|n| n.as_u64().and_then(|n| u8::try_from(n).ok()).ok_or_else(|| JsError::new("not a byte")))
            .collect(),
        _ => Err(JsError::new("no bytes")),
    }
}

/// The bytes the claim hashes for a CBOR assertion, for tests and for checking what a wallet gets.
#[wasm_bindgen(js_name = cborAssertionBoxPayload)]
pub fn cbor_assertion_box_payload_js(label: String, cbor: Vec<u8>, salt: Option<Vec<u8>>) -> Vec<u8> {
    cbor_assertion_box_payload(&label, &cbor, salt.as_deref())
}
