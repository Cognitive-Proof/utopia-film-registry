import { redirect } from 'next/navigation'

import { currentUser } from '@/lib/auth'
import { FAKE_LOGIN } from '@/lib/config'

import { FakeLogin, UtopiaIdButton } from './sign-in'

export const dynamic = 'force-dynamic'

const ERRORS: Record<string, string> = {
  access_denied: 'You cancelled the sign-in, or the wallet declined to show the card.',
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams
  const callbackURL = next?.startsWith('/') && !next.startsWith('//') ? next : '/films'
  if (await currentUser()) redirect(callbackURL)
  return (
    <div className="auth-box">
      <h1>Sign in</h1>
      <p className="muted">
        Sign in with Utopia ID: you&apos;ll scan a code with your wallet and show your Citizen Card. The registry gets only
        your name.
      </p>
      {error && (
        <p className="error" role="alert">
          {ERRORS[error] ?? `You are not signed in (${error}).`}
        </p>
      )}
      <UtopiaIdButton callbackURL={callbackURL} />
      <p className="muted small">
        No Citizen Card yet? Get one from the{' '}
        <a href="https://citizens.utopia-world.dev">Utopia Citizenship Office</a>.
      </p>
      {FAKE_LOGIN && <FakeLogin callbackURL={callbackURL} />}
    </div>
  )
}
