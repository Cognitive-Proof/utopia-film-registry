import Link from 'next/link'
import { redirect } from 'next/navigation'

import { currentUser } from '@/lib/auth'
import { listFilmsOf } from '@/lib/films'

export const dynamic = 'force-dynamic'

export default async function MyFilms() {
  const user = await currentUser()
  if (!user) redirect('/login?next=/films')
  const list = await listFilmsOf(user.id)
  return (
    <>
      <div className="row spread">
        <h1>My films</h1>
        <Link href="/films/new" className="button">
          Register a film
        </Link>
      </div>
      {list.length === 0 ? (
        <div className="card">
          <p>You haven&apos;t registered a film yet.</p>
          <Link href="/films/new">Register your first film</Link>
        </div>
      ) : (
        <div className="grid">
          {list.map((f) => (
            <div key={f._id} className="card film-tile">
              <h3>
                <Link href={`/f/${f._id}`}>{f.current.title}</Link>
              </h3>
              <div className="muted small">
                {[f.current.kind, f.current.year].filter(Boolean).join(' · ')} · {f.current.credits.length} credits
              </div>
              <div className="row small" style={{ marginTop: 8 }}>
                <span className="pill">v{f.currentVersion}</span>
                <code className="muted">{f._id}</code>
              </div>
              <div className="row" style={{ marginTop: 14 }}>
                <Link href={`/films/${f._id}/sign`} className="button button-ghost button-sm">
                  Sign a video file
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
