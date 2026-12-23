// The C2PA side: c2pa-rs in WebAssembly (signer/), one worker thread per file.
import path from 'node:path'

// Asked of Node at run time: a bundler that sees `new Worker` would bundle the worker, and lose the .wasm file beside it
const { Worker } = process.getBuiltinModule('node:worker_threads')

export type VideoFormat = 'video/mp4' | 'video/quicktime'

/** `toBeSigned` is the COSE Sig_structure; `checked` holds the bytes of each assertion the wallet checks, by label. */
export type WalletSign = (toBeSigned: Uint8Array, checked: Record<string, Uint8Array>) => Promise<Uint8Array>

export type SignOptions = {
  manifest: Record<string, unknown>
  claimChainPem: string
  claimKeyPem: string
  walletChain: string[]
  walletKey: string
  referenced: string[]
  roles: string[]
  checked: string[]
  settings: string
}

export type ManifestStore = {
  active_manifest?: string
  validation_state?: 'Invalid' | 'Valid' | 'Trusted'
  manifests: Record<string, { title?: string; assertions: { label: string; data: unknown }[]; [k: string]: unknown }>
  validation_results?: { activeManifest?: Record<'success' | 'informational' | 'failure', { code: string; explanation?: string }[]> }
}

type Reply =
  | { need: 'signature'; toBeSigned: Uint8Array; checked: Record<string, Uint8Array> }
  | { done: { signed?: Uint8Array; identity?: Uint8Array; store: string } }
  | { failed: string }

function run(data: Record<string, unknown>, walletSign?: WalletSign) {
  return new Promise<{ signed?: Uint8Array; identity?: Uint8Array; store: ManifestStore }>((resolve, reject) => {
    const worker = new Worker(path.join(/* turbopackIgnore: true */ process.cwd(), 'signer', 'worker.mjs'), { workerData: data })
    worker.on('message', (m: Reply) => {
      if ('need' in m) {
        void (walletSign ?? (() => Promise.reject(new Error('no wallet'))))(m.toBeSigned, m.checked).then(
          (signature) => worker.postMessage({ signature }),
          (e: unknown) => worker.postMessage({ error: e instanceof Error ? e.message : String(e) }),
        )
      } else if ('done' in m) resolve({ ...m.done, store: JSON.parse(m.done.store) as ManifestStore })
      else reject(new Error(m.failed))
    })
    worker.on('error', reject)
    worker.on('exit', () => reject(new Error('the signer stopped')))
  })
}

/** Signs `asset`, asking `walletSign` for the identity signature. Returns the file, its identity assertion and manifests. */
export async function signVideo(format: VideoFormat, asset: Uint8Array, options: SignOptions, walletSign: WalletSign) {
  const { signed, identity, store } = await run({ job: 'sign', format, asset, options, settings: options.settings }, walletSign)
  return { signed: signed!, identity: identity!, store }
}

export const readVideo = async (format: VideoFormat, asset: Uint8Array, settings: string) =>
  (await run({ job: 'read', format, asset, settings })).store
