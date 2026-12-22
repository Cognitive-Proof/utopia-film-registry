import type { Metadata } from 'next'
import Link from 'next/link'

import { AuthNav } from './components/auth-nav'
import './globals.css'

export const metadata: Metadata = {
  title: 'Utopia Film Registry',
  description: 'A permanent ID for every film, its cast and crew, and a signed record for C2PA manifests.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="header">
          <div className="wrap header-inner">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden />
              <span>
                <span className="brand-name">Utopia Film Registry</span>
                <span className="brand-sub">Permanent IDs for films, cast and crew</span>
              </span>
            </Link>
            <AuthNav />
          </div>
        </header>
        <main className="wrap main">{children}</main>
        <footer className="footer">
          <div className="wrap">
            A test registry in Utopia World. Utopia is fictional: its records and certificates must never be trusted outside it.
          </div>
        </footer>
      </body>
    </html>
  )
}
