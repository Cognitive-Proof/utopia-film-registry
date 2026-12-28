// Signing a video into the registry, from the upload to the signed file. A job is kept in memory only: its video is
// there too, and the wallet's WebSocket ends at this process, so the registry runs as one instance. The database gets
// nothing: the file names the film, and the film doesn't name the file.
import { createHash, randomBytes, randomInt, sign } from 'node:crypto'

import { CawgSignoffRequester, SignoffDeclined, SignoffExpired, SignoffRefusal, SignoffWalletProblem } from '@cognitive-proof/credo-cawg'
import QRCode from 'qrcode'

import { filmUrl, PUBLIC_URL } from '../config'
import type { Film } from '../db'
import { InputError } from '../films'
import { issuerIdentity } from '../identity'
import { registryAssertion } from '../record'
import { didcommAgent } from './didcomm'
import { signingPki } from './pki'
import { signVideo, type VideoFormat } from './signer'
import { putVideo } from './store'

export const MAX_VIDEO_BYTES = 20 * 1024 * 1024
export const MAX_THUMBNAIL_BYTES = 256 * 1024
/** For the wallet to connect and the person to approve. */
const APPROVE_MS = 10 * 60_000
const KEEP_FINISHED_MS = 30 * 60_000
const MAX_WAITING = 20
const MAX_SIGNING = 3
const LABEL = 'cawg.registry'

export class Busy extends Error {}

export type JobState = 'waiting' | 'connected' | 'approved' | 'signed' | 'declined' | 'failed'
export type JobView = {
  id: string
  state: JobState
  code: string
  filename: string
  expiresAt: string
  invitation?: { url: string; qr: string }
  signer?: { name?: string; email?: string }
  error?: string
}
type Job = JobView & { ownerId: string; filmId: string; signoff: CawgSignoffRequester; finishedAt?: number; ended?: string }

const g = globalThis as typeof globalThis & { __filmRegistryJobs?: Map<string, Job>; __filmRegistrySigning?: { n: number } }
const jobs = (g.__filmRegistryJobs ??= new Map())
const signing = (g.__filmRegistrySigning ??= { n: 0 })
/** Ends a job from this side: whatever waits for the wallet stops, and the page shows `why`. */
function end(job: Job, why: string) {
  job.ended = why
  job.signoff.close(why)
}
const finished = (job: Job) => ['signed', 'declined', 'failed'].includes(job.state)

/** Reads a video's type from its boxes: MP4 or QuickTime, with a movie header. */
export function videoFormat(bytes: Buffer): VideoFormat {
  const boxes = new Map<string, number>()
  for (let at = 0; at + 8 <= bytes.length; ) {
    let size = bytes.readUInt32BE(at)
    const type = bytes.toString('latin1', at + 4, at + 8)
    if (size === 1 && at + 16 <= bytes.length) size = Number(bytes.readBigUInt64BE(at + 8))
    if (size === 0) size = bytes.length - at
    if (size < 8 || at + size > bytes.length) throw new InputError('This file is damaged or incomplete, or not an MP4 or MOV video')
    if (!boxes.has(type)) boxes.set(type, at)
    at += size
  }
  const ftyp = boxes.get('ftyp')
  if (ftyp === undefined || !boxes.has('moov')) throw new InputError('Choose an MP4 or MOV video')
  return bytes.toString('latin1', ftyp + 8, ftyp + 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4'
}

/** What the page says about a failure. */
function messageFor(job: Job, e: unknown): string {
  if (job.ended) return job.ended
  if (e instanceof SignoffDeclined) return 'Declined in the wallet.'
  if (e instanceof SignoffExpired) return `${e.message}.`
  if (e instanceof SignoffRefusal) return `The wallet’s answer was refused: ${e.message}.`
  if (e instanceof SignoffWalletProblem || e instanceof Busy) return e.message
  return 'The video could not be signed. It may be damaged, or carry a manifest that can’t be read.'
}

const cleanName = (name: string) => name.replace(/\p{C}|[\\/"]/gu, ' ').trim().slice(0, 120) || 'video.mp4'
const signedName = (name: string) => name.replace(/(\.[A-Za-z0-9]{1,5})?$/, (ext) => `-signed${ext || '.mp4'}`)

function view(job: Job): JobView {
  const { id, state, code, filename, expiresAt, invitation, signer, error } = job
  return { id, state, code, filename, expiresAt, ...(state === 'waiting' ? { invitation } : {}), signer, error }
}

export function getJob(ownerId: string, filmId: string, id: string): JobView | null {
  const job = jobs.get(id)
  return job && job.ownerId === ownerId && job.filmId === filmId ? view(job) : null
}

export function cancelJob(ownerId: string, filmId: string, id: string) {
  const job = jobs.get(id)
  if (job && job.ownerId === ownerId && job.filmId === filmId && !finished(job)) end(job, 'Cancelled.')
}

/** Starts a signing: checks the video and makes the invitation. The rest goes on by itself. */
export async function startJob(ownerId: string, film: Film, file: { name: string; bytes: Buffer; thumbnail: Buffer }): Promise<JobView> {
  if (!file.bytes.length) throw new InputError('The file is empty')
  if (file.bytes.length > MAX_VIDEO_BYTES) throw new InputError('The file is larger than 20 MB')
  const format = videoFormat(file.bytes)
  const thumbnail = file.thumbnail
  // Wallets refuse a request without one
  if (!thumbnail.length) throw new InputError('The upload needs a thumbnail: a JPEG of at most 256 KB')
  if (thumbnail.length > MAX_THUMBNAIL_BYTES || !thumbnail.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) throw new InputError('The thumbnail must be a JPEG of at most 256 KB')

  for (const [id, job] of jobs) {
    if (job.finishedAt && Date.now() - job.finishedAt > KEEP_FINISHED_MS) jobs.delete(id)
    // One at a time for each filmmaker: a new one takes the place of one still waiting
    else if (job.ownerId === ownerId && !finished(job)) end(job, 'Replaced by a newer signing.')
  }
  if ([...jobs.values()].filter((j) => !finished(j)).length >= MAX_WAITING) throw new Busy('Too many videos are being signed. Try again in a few minutes.')

  const [pki, identity, agent] = await Promise.all([signingPki(), issuerIdentity(), didcommAgent()])
  const filename = cleanName(file.name)
  const code = String(randomInt(10_000)).padStart(4, '0')
  const title = film.current.title
  const assertion = registryAssertion(film._id)
  const role = ['cawg.creator']
  const signoff = await CawgSignoffRequester.create(agent, {
    label: 'Utopia Film Registry',
    goal: `Sign a video of “${title}”`,
    domain: `${PUBLIC_URL}/sign-off`,
    purpose: `Sign ${filename} into the Utopia Film Registry as “${title}”. Code ${code}`,
    requesterDid: identity.did,
    requesterKey: { kid: identity.kid, sign: async (data) => sign(null, data, identity.privateKey) },
    asset: { format, sha256: createHash('sha256').update(file.bytes).digest('base64url') },
    thumbnail,
    assertions: [
      { label: 'c2pa.actions.v2', summary: 'Opened by the Utopia Film Registry; the picture and sound are unchanged' },
      { label: LABEL, summary: `Belongs to the film at ${filmUrl(film._id)}`, content: assertion },
    ],
    role,
    acceptedRoots: pki.cawgRoots,
    approvalMs: APPROVE_MS,
  })
  const job: Job = {
    id: randomBytes(16).toString('hex'),
    ownerId,
    filmId: film._id,
    state: 'waiting',
    code,
    filename,
    expiresAt: signoff.expiresAt.toISOString(),
    invitation: {
      url: signoff.invitationUrl,
      qr: await QRCode.toString(signoff.invitationUrl, { type: 'svg', errorCorrectionLevel: 'L', margin: 2 }),
    },
    signoff,
  }
  jobs.set(job.id, job)

  const run = async () => {
    await signoff.connected()
    job.state = 'connected'
    const signer = await signoff.consent()
    job.signer = { name: /CN=([^,+]+)/.exec(signer.subject)?.[1], email: signer.emails[0] }
    job.state = 'approved'
    if (signing.n >= MAX_SIGNING) throw new Busy('Too many videos are being signed. Try again in a minute.')
    signing.n++
    try {
      const { signed, identity: identityAssertion, store } = await signVideo(
        format,
        file.bytes,
        {
          manifest: {
            title: filename,
            claim_generator_info: [{ name: 'Utopia Film Registry', version: '1.0' }],
            assertions: [{ label: LABEL, data: assertion, created: true }],
          },
          claimChainPem: pki.claimChainPem,
          claimKeyPem: pki.claimKeyPem,
          walletChain: signer.chain.map((c) => Buffer.from(c).toString('base64')),
          walletKey: Buffer.from(signer.publicKey).toString('base64'),
          referenced: ['c2pa.actions.v2', LABEL],
          roles: role,
          checked: [LABEL],
          settings: pki.settings,
        },
        (toBeSigned, checked) => signoff.sign(toBeSigned, checked),
      )
      // Nothing leaves the registry that a validator wouldn't accept
      const results = store.validation_results?.activeManifest
      const succeeded = (results?.success ?? []).map((s) => s.code)
      const missing = ['signingCredential.trusted', 'assertion.bmffHash.match', 'cawg.x509.credential.trusted'].filter((c) => !succeeded.includes(c))
      if (!results || results.failure.length || missing.length || store.validation_state === 'Invalid') {
        throw new Error(`the signed file did not validate: ${[...(results?.failure ?? []).map((f) => f.code), ...missing.map((c) => `no ${c}`)].join(', ')}`)
      }
      await putVideo(ownerId, job.id, signed, { filename: signedName(filename), format })
      await signoff.ack({ asset: signed, manifestLabel: store.active_manifest!, identity: identityAssertion }).catch((e: unknown) => console.warn('sign-off: the ack was not delivered:', (e as Error).message))
      job.state = 'signed'
    } finally {
      signing.n--
    }
  }
  void run()
    .catch(async (e: unknown) => {
      job.state = e instanceof SignoffDeclined ? 'declined' : 'failed'
      job.error = messageFor(job, e)
      if (job.state === 'failed') console.warn(`signing ${job.id} failed: ${e instanceof Error ? e.message : String(e)}`)
      await signoff.fail(e)
    })
    .finally(() => {
      job.finishedAt = Date.now()
    })
  return view(job)
}
