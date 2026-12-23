'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { signInWithUtopiaId, signIn, signUp } from '@/lib/auth-client'

export function UtopiaIdButton({ callbackURL }: { callbackURL: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  return (
    <>
      <button
        className="button"
        style={{ width: '100%' }}
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          setError(undefined)
          const problem = await signInWithUtopiaId(callbackURL)
          if (problem) {
            setError(problem)
            setBusy(false)
          }
        }}
      >
        {busy ? 'Going to Utopia ID…' : 'Sign in with Utopia ID'}
      </button>
      {error && <p className="error">{error}</p>}
    </>
  )
}

/** FAKE_LOGIN only (localhost, never production): be anyone, by email and password. */
export function FakeLogin({ callbackURL }: { callbackURL: string }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(undefined)
    let { error } = await signIn.email({ email, password })
    if (error && name) ({ error } = await signUp.email({ name, email, password }))
    if (error) return setError(error.message ?? 'Could not sign in')
    router.push(callbackURL)
    router.refresh()
  }

  return (
    <div className="banner" style={{ marginTop: 20 }}>
      <strong>Fake login (FAKE_LOGIN, localhost only)</strong>
      <p className="small muted">Anyone can be anyone here. Signs in, or with a name, makes the account first.</p>
      <form className="form" onSubmit={submit}>
        <input placeholder="Name (to make a new account)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Fake name" />
        <input type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Fake email" />
        <input type="password" required minLength={8} placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Fake password" />
        {error && <p className="error">{error}</p>}
        <button className="button button-ghost">Fake sign-in</button>
      </form>
    </div>
  )
}
