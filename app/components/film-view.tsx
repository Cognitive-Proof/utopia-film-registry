// A film version, as the public page shows it: credits, the URL for manifests, the record and the version history.
import Link from 'next/link'

import { filmUrl, versionUrl } from '@/lib/config'
import type { Film, FilmVersion } from '@/lib/db'
import { listVersions } from '@/lib/films'
import { JOBS_BY_CODE, SECTIONS, type Section } from '@/lib/jobs'
import { registryAssertion } from '@/lib/record'

import { CopyBlock, CopyField } from './copy-field'

const TITLES: Record<Section, string> = { cast: 'Cast', crew: 'Crew', company: 'Companies', thanks: 'Thanks' }

export async function FilmView({ film, version, isOwner }: { film: Film; version: FilmVersion; isOwner: boolean }) {
  const key = film._id
  const d = version.data
  const versions = await listVersions(key)
  const latest = version.version === film.currentVersion
  const recordBase = latest ? `/f/${key}/record` : `/f/${key}/v/${version.version}/record`
  return (
    <>
      {!latest && (
        <div className="banner">
          You&apos;re looking at version {version.version}, saved {version.createdAt.toISOString().slice(0, 10)}. The current version is{' '}
          <Link href={`/f/${key}`}>version {film.currentVersion}</Link>.
        </div>
      )}
      <div className="film-head">
        <div>
          <div className="row">
            <span className="pill pill-accent">{d.kind}</span>
            <span className="pill">version {version.version}</span>
          </div>
          <h1>{d.title}</h1>
          <div className="film-meta">
            {d.year ? `${d.year} · ` : ''}
            {d.credits.length} credits · saved {version.createdAt.toISOString().slice(0, 16).replace('T', ' ')} UTC
          </div>
        </div>
        {isOwner && latest && (
          <div className="row">
            <Link href={`/films/${key}/sign`} className="button">
              Sign a video file
            </Link>
            <Link href={`/films/${key}/edit`} className="button button-ghost">
              Edit film
            </Link>
          </div>
        )}
      </div>

      <div className="two-col" style={{ marginTop: 24 }}>
        <div>
          {SECTIONS.map((section) => {
            const rows = d.credits
              .filter((c) => c.section === section)
              .sort((a, b) => (a.billingOrder ?? Infinity) - (b.billingOrder ?? Infinity))
            if (!rows.length) return null
            return (
              <section key={section}>
                <h2>{TITLES[section]}</h2>
                <table className="credits-table">
                  <thead>
                    <tr>
                      <th>{section === 'company' ? 'Company' : 'Name'}</th>
                      <th>{section === 'cast' ? 'Character' : 'Job'}</th>
                      <th>Screen credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((c, i) => (
                      <tr key={i}>
                        <td>
                          <Link href={`/p/${c.personId}`}>{c.personName}</Link>
                          {c.creditedAs && c.creditedAs !== c.personName && <div className="muted small">as “{c.creditedAs}”</div>}
                        </td>
                        <td>
                          {section === 'cast' ? c.character || <span className="muted">{JOBS_BY_CODE.get(c.job)?.label}</span> : JOBS_BY_CODE.get(c.job)?.label}
                          {section === 'cast' && c.job !== 'actor' && c.character && <div className="muted small">{JOBS_BY_CODE.get(c.job)?.label}</div>}
                        </td>
                        <td>
                          {c.status}
                          {c.billingOrder ? <span className="muted small"> · #{c.billingOrder}</span> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )
          })}
          {d.credits.length === 0 && <p className="muted">No credits yet.</p>}
        </div>

        <aside className="side">
          <div className="card">
            <h3>Film URL</h3>
            <p className="muted small">Permanent. Put it in every encode&apos;s manifest; it always resolves to the current version.</p>
            <CopyField value={filmUrl(key)} label="Film URL" />
          </div>
          <div className="card">
            <h3>cawg.registry assertion</h3>
            <p className="muted small">Add this assertion to the manifest and list it in the CAWG identity assertion&apos;s referenced assertions.</p>
            <CopyBlock value={JSON.stringify(registryAssertion(key), null, 2)} label="cawg.registry assertion" />
          </div>
          <div className="card">
            <h3>Signed record</h3>
            <p className="muted small">
              Version {version.version} as a W3C Verifiable Credential (VC-JWT), signed by the registry.
            </p>
            <div className="row">
              <a className="button button-sm" href={`${recordBase}?download=1`}>
                Download record
              </a>
              <a className="button button-ghost button-sm" href={recordBase}>
                View
              </a>
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>
              Record ID: <code>{versionUrl(key, version.version)}</code>
            </p>
          </div>
          <div className="card">
            <h3>Versions</h3>
            <ul className="versions">
              {versions.map((v) => (
                <li key={v.version} className="row spread">
                  {v.version === version.version ? (
                    <strong>v{v.version}</strong>
                  ) : (
                    <Link href={v.version === film.currentVersion ? `/f/${key}` : `/f/${key}/v/${v.version}`}>v{v.version}</Link>
                  )}
                  <span className="muted small">{v.createdAt.toISOString().slice(0, 16).replace('T', ' ')}</span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </>
  )
}
