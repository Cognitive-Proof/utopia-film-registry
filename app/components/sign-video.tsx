'use client'

import { useEffect, useRef, useState } from 'react'

import type { JobView } from '@/lib/signing/jobs'

import { CopyField } from './copy-field'

const MAX_BYTES = 20 * 1024 * 1024
const MAX_THUMBNAIL_BYTES = 256 * 1024
const STEPS = ['Scan the code with your wallet', 'Approve in the wallet', 'Sign the file', 'Download it']
const STEP_OF: Record<string, number> = { waiting: 0, connected: 1, approved: 2, signed: 3 }

/** A frame of the video as a small JPEG, for the wallet to show; undefined when the browser can't play the file. */
async function frameOf(file: File): Promise<Blob | undefined> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  try {
    video.muted = true
    video.preload = 'auto'
    const ready = new Promise<void>((resolve, reject) => {
      video.onseeked = () => resolve()
      video.onerror = () => reject(new Error('cannot play'))
      video.onloadeddata = () => (video.currentTime = Math.min(1, (video.duration || 0) / 2))
      setTimeout(() => reject(new Error('too slow')), 5000)
    })
    video.src = url
    await ready
    const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height)
    return (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))) ?? undefined
  } catch {
    return undefined
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A card in place of a frame, for a file the browser can't play: wallets need a picture, and this one says it isn't the video. */
async function cardFor(name: string): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 180
  const c = canvas.getContext('2d')!
  c.fillStyle = '#222'
  c.fillRect(0, 0, 320, 180)
  c.fillStyle = '#fff'
  c.textAlign = 'center'
  c.font = '600 18px sans-serif'
  c.fillText('No preview of this video', 160, 84)
  c.font = '14px sans-serif'
  c.fillText(name.length > 36 ? `${name.slice(0, 35)}…` : name, 160, 112, 300)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
  if (!blob) throw new Error('no thumbnail')
  return blob
}

export function SignVideo({ filmKey }: { filmKey: string }) {
  const [job, setJob] = useState<JobView | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const base = `/api/films/${filmKey}/sign`
  const id = job?.id
  const live = Boolean(job && job.state in STEP_OF && job.state !== 'signed')

  useEffect(() => {
    if (!id || !live) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const res = await fetch(`${base}/${id}`, { cache: 'no-store' })
        const body = await res.json()
        if (stopped) return
        if (res.ok) setJob(body)
        else if (res.status < 500) {
          setJob(null)
          setError(body.error ?? 'This signing has ended. Start again.')
          return
        }
      } catch {
        // The network came and went: ask again
      }
      if (!stopped) timer = setTimeout(poll, 1000)
    }
    timer = setTimeout(poll, 1000)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [base, id, live])

  async function start(e: React.FormEvent) {
    e.preventDefault()
    const file = input.current?.files?.[0]
    setError('')
    if (!file) return setError('Choose a video first.')
    if (file.size > MAX_BYTES) return setError('The file is larger than 20 MB.')
    setBusy(true)
    try {
      const form = new FormData()
      form.set('file', file)
      const frame = await frameOf(file)
      const thumbnail = frame && frame.size <= MAX_THUMBNAIL_BYTES ? frame : await cardFor(file.name)
      form.set('thumbnail', new File([thumbnail], 'frame.jpg', { type: 'image/jpeg' }))
      const res = await fetch(base, { method: 'POST', body: form })
      const body = await res.json().catch(() => ({}))
      if (res.ok) setJob(body)
      else setError(body.error ?? 'The upload failed. Try again.')
    } catch {
      setError('The upload failed. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (id) await fetch(`${base}/${id}`, { method: 'DELETE' }).catch(() => undefined)
    setJob(null)
  }

  if (!job) {
    return (
      <form className="card form sign" onSubmit={start}>
        <label>
          Video file
          <input ref={input} type="file" accept="video/mp4,video/quicktime,.mp4,.mov" disabled={busy} />
        </label>
        <p className="muted small" style={{ margin: 0 }}>
          MP4 or MOV, up to 20 MB. If it already carries Content Credentials, they are kept.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div>
          <button className="button" disabled={busy}>
            {busy ? 'Uploading…' : 'Upload and sign'}
          </button>
        </div>
      </form>
    )
  }

  const step = STEP_OF[job.state]
  if (step === undefined) {
    return (
      <div className="card sign" role="alert">
        <div>
          <h2 style={{ marginTop: 0 }}>{job.state === 'declined' ? 'Declined' : 'Not signed'}</h2>
          <p>{job.error}</p>
        </div>
        <div>
          <button className="button" onClick={() => setJob(null)}>
            Start again
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="card sign">
      <div className={job.invitation ? 'sign-scan' : undefined}>
        {job.invitation && <div className="qr" role="img" aria-label="Invitation for your wallet" dangerouslySetInnerHTML={{ __html: job.invitation.qr }} />}
        <div className="form">
          <strong>{job.filename}</strong>
          <ol className="sign-steps" aria-live="polite">
            {STEPS.map((text, i) => (
              <li key={text} data-state={i < step ? 'done' : i === step ? 'now' : 'later'} aria-current={i === step ? 'step' : undefined}>
                {text}
              </li>
            ))}
          </ol>
          {step < 2 && (
            <div>
              <div className="muted small">Your wallet shows this code. If it doesn&apos;t match, decline.</div>
              <div className="match-code">{job.code}</div>
            </div>
          )}
          {job.signer && (
            <p style={{ margin: 0 }}>
              Signed off by <strong>{job.signer.name ?? job.signer.email}</strong>
              {job.signer.name && job.signer.email ? ` (${job.signer.email})` : ''}
            </p>
          )}
          {job.invitation && <CopyField value={job.invitation.url} label="Invitation link" />}
        </div>
      </div>
      {job.state === 'signed' ? (
        <div className="row">
          <a className="button" href={`${base}/${job.id}/file`}>
            Download the signed file
          </a>
          <button className="button button-ghost" onClick={() => setJob(null)}>
            Sign another
          </button>
          <span className="muted small">Kept for 7 days, then deleted.</span>
        </div>
      ) : (
        <div>
          <button className="button button-ghost" onClick={cancel}>
            Cancel
          </button>
        </div>
      )}
    </div>
  )
}
