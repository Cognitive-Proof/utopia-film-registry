// Runs one job of the WASM signer in a worker thread: its memory goes away with it, signing doesn't block the server,
// and a c2pa-rs panic on a malformed file ends the worker rather than the registry.
import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'

const wasm = createRequire(import.meta.url)('./pkg/film_registry_signer.js')

/** Asks the main thread for the wallet's signature. */
const walletSign = (toBeSigned, checked) =>
  new Promise((resolve, reject) => {
    parentPort.once('message', (m) => (m.signature ? resolve(m.signature) : reject(new Error(m.error ?? 'no signature'))))
    parentPort.postMessage({ need: 'signature', toBeSigned, checked })
  })

const { job, format, asset, options, settings } = workerData
try {
  if (job === 'sign') {
    const signed = await wasm.sign(format, asset, JSON.stringify(options), walletSign)
    parentPort.postMessage({ done: { signed, identity: wasm.identityAssertion(format, signed), store: wasm.read(format, signed, settings) } })
  } else {
    parentPort.postMessage({ done: { store: wasm.read(format, asset, settings) } })
  }
} catch (e) {
  parentPort.postMessage({ failed: e?.message ?? String(e) })
}
parentPort.close()
