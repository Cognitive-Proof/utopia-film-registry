import Link from 'next/link'

import { recentFilms } from '@/lib/films'

export const dynamic = 'force-dynamic'

const example = `{
  "registries": [
    { "url": "https://film-registry.utopia-world.dev/f/7Kq3xZpQ2m" }
  ]
}`

export default async function Home() {
  const films = await recentFilms()
  return (
    <>
      <section className="hero">
        <h1>One permanent ID for your film</h1>
        <p className="lede">
          Register your film with its cast and crew. You get a permanent URL to carry in the C2PA manifest of every encode,
          so a manifest stays small and the credits can change after release. Anyone can download a signed record of any
          version.
        </p>
        <div className="row">
          <Link href="/films/new" className="button">
            Register a film
          </Link>
          <a href="#how" className="button button-ghost">
            How it works
          </a>
        </div>
      </section>

      <div className="steps" id="how">
        <div className="card">
          <div className="step-n">1</div>
          <h3>Register</h3>
          <p className="muted small">Enter the title, then pick the cast and crew from the registry or add new people.</p>
        </div>
        <div className="card">
          <div className="step-n">2</div>
          <h3>Reference it</h3>
          <p className="muted small">
            Put the film&apos;s URL in a <code>cawg.registry</code> assertion. Every re-encode carries the same URL.
          </p>
        </div>
        <div className="card">
          <div className="step-n">3</div>
          <h3>Keep it current</h3>
          <p className="muted small">Each edit is a new version. The URL always resolves to the latest; old versions stay.</p>
        </div>
        <div className="card">
          <div className="step-n">4</div>
          <h3>Download the record</h3>
          <p className="muted small">A W3C Verifiable Credential (VC-JWT) signed by the registry, for any version.</p>
        </div>
      </div>

      <h2>The assertion</h2>
      <p className="muted">
        A list, so one work can be in several registries. The CAWG identity assertion lists it in its referenced assertions.
      </p>
      <pre className="code">{example}</pre>

      {films.length > 0 && (
        <>
          <h2>Recently updated</h2>
          <div className="grid">
            {films.map((f) => (
              <Link key={f._id} href={`/f/${f._id}`} className="card film-tile">
                <h3>{f.current.title}</h3>
                <div className="muted small">
                  {[f.current.kind, f.current.year].filter(Boolean).join(' · ')} · {f.current.credits.length} credits · v{f.currentVersion}
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  )
}
