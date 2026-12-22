'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

import { signUp } from '@/lib/auth-client'

export default function SignupPage() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const { error } = await signUp.email({ name, email, password })
    setBusy(false)
    if (error) return setError(error.message ?? 'Could not create the account')
    router.push('/films/new')
    router.refresh()
  }

  return (
    <div className="auth-box">
      <h1>Create an account</h1>
      <p className="muted">Register your films, their cast and crew, and download signed records.</p>
      <form className="form" onSubmit={submit}>
        <label>
          Your name
          <input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Email
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password (8 characters or more)
          <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="button" disabled={busy}>
          {busy ? 'Creating…' : 'Create account'}
        </button>
      </form>
      <p className="muted small">
        Already registered? <Link href="/login">Sign in</Link>
      </p>
    </div>
  )
}
