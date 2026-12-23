'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { signOut, useSession } from '@/lib/auth-client'

export function AuthNav() {
  const { data: session, isPending } = useSession()
  const router = useRouter()
  if (isPending) return <nav className="nav" />
  if (!session) {
    return (
      <nav className="nav">
        <Link href="/login">Sign in</Link>
        <Link href="/login?next=/films/new" className="button button-sm">
          Register a film
        </Link>
      </nav>
    )
  }
  return (
    <nav className="nav">
      <Link href="/films">My films</Link>
      <Link href="/films/new">New film</Link>
      <span className="nav-user">{session.user.name}</span>
      <button
        className="button button-ghost button-sm"
        onClick={async () => {
          await signOut()
          router.push('/')
          router.refresh()
        }}
      >
        Sign out
      </button>
    </nav>
  )
}
