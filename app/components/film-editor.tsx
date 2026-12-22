'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'

import { JOBS, JOBS_BY_CODE, type Section } from '@/lib/jobs'

type PersonRef = { key: string; name: string; kind: 'person' | 'organization' }
type Status = 'credited' | 'uncredited' | 'unknown'

export type EditorCredit = {
  person: PersonRef
  job: string
  creditedAs: string
  character: string
  billingOrder: string
  status: Status
}

export type EditorFilm = {
  key?: string
  title: string
  kind: 'feature' | 'short' | 'other'
  year: string
  credits: EditorCredit[]
}

const SECTION_TITLES: Record<Section, string> = {
  cast: 'Cast',
  crew: 'Crew',
  company: 'Companies',
  thanks: 'Thanks',
}

const DEFAULT_JOB: Record<Section, string> = { cast: 'actor', crew: 'director', company: 'production_company', thanks: 'special_thanks' }

/** Search the registry's people, or add a new one. */
function PersonPicker({ section, onPick }: { section: Section; onPick: (p: PersonRef) => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<PersonRef[]>([])
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const kind: PersonRef['kind'] = section === 'company' ? 'organization' : 'person'

  useEffect(() => {
    if (!open) return
    const t = setTimeout(async () => {
      const res = await fetch(`/api/people?q=${encodeURIComponent(q)}`)
      if (res.ok) setResults(await res.json())
    }, 150)
    return () => clearTimeout(t)
  }, [q, open])

  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  async function add() {
    setError(null)
    const res = await fetch('/api/people', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: q, kind }),
    })
    const body = await res.json()
    if (!res.ok) return setError(body.error ?? 'Could not add')
    pick(body)
  }

  function pick(p: PersonRef) {
    onPick(p)
    setQ('')
    setOpen(false)
  }

  const exact = results.some((r) => r.name.toLowerCase() === q.trim().toLowerCase())
  return (
    <div className="picker" ref={box}>
      <input
        placeholder={section === 'company' ? 'Add a company: search or type a new name' : `Add to ${SECTION_TITLES[section].toLowerCase()}: search or type a new name`}
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        aria-label={`Add to ${SECTION_TITLES[section]}`}
      />
      {open && (results.length > 0 || q.trim()) && (
        <div className="picker-results">
          {results.map((r) => (
            <button type="button" key={r.key} onClick={() => pick(r)}>
              <span>{r.name}</span>
              <span className="muted small">
                {r.kind === 'organization' ? 'organization' : 'person'} · <code>p/{r.key}</code>
              </span>
            </button>
          ))}
          {q.trim() && !exact && (
            <button type="button" onClick={add}>
              <span>
                Add “{q.trim()}” as a new {kind}
              </span>
              <span className="muted small">new</span>
            </button>
          )}
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}

function CreditRow({
  credit,
  onChange,
  onRemove,
}: {
  credit: EditorCredit
  onChange: (c: EditorCredit) => void
  onRemove: () => void
}) {
  const section = JOBS_BY_CODE.get(credit.job)?.section ?? 'crew'
  const jobs = JOBS.filter((j) => j.section === section)
  const uncredited = credit.status === 'uncredited'
  return (
    <div className="credit-row">
      <div className="person">
        {credit.person.name}
        <small>{credit.person.kind}</small>
      </div>
      <select value={credit.job} onChange={(e) => onChange({ ...credit, job: e.target.value })} aria-label="Job">
        {[...new Set(jobs.map((j) => j.department))].map((dept) => (
          <optgroup key={dept} label={dept}>
            {jobs
              .filter((j) => j.department === dept)
              .map((j) => (
                <option key={j.code} value={j.code}>
                  {j.label}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      {section === 'cast' ? (
        <input placeholder="Character" value={credit.character} onChange={(e) => onChange({ ...credit, character: e.target.value })} aria-label="Character" />
      ) : (
        <span />
      )}
      <input
        placeholder="Credited as"
        value={uncredited ? '' : credit.creditedAs}
        disabled={uncredited}
        onChange={(e) => onChange({ ...credit, creditedAs: e.target.value })}
        aria-label="Credited as"
      />
      <input
        placeholder="Order"
        inputMode="numeric"
        value={uncredited ? '' : credit.billingOrder}
        disabled={uncredited}
        onChange={(e) => onChange({ ...credit, billingOrder: e.target.value.replace(/\D/g, '') })}
        aria-label="Billing order"
      />
      <select value={credit.status} onChange={(e) => onChange({ ...credit, status: e.target.value as Status })} aria-label="Screen credit">
        <option value="credited">credited</option>
        <option value="uncredited">uncredited</option>
        <option value="unknown">unknown</option>
      </select>
      <button type="button" className="button button-ghost button-sm" onClick={onRemove} aria-label={`Remove ${credit.person.name}`}>
        Remove
      </button>
    </div>
  )
}

export function FilmEditor({ initial }: { initial: EditorFilm }) {
  const router = useRouter()
  const [film, setFilm] = useState<EditorFilm>(initial)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const bySection = useMemo(() => {
    const groups: Record<Section, { credit: EditorCredit; index: number }[]> = { cast: [], crew: [], company: [], thanks: [] }
    film.credits.forEach((credit, index) => groups[JOBS_BY_CODE.get(credit.job)?.section ?? 'crew'].push({ credit, index }))
    return groups
  }, [film.credits])

  const setCredit = (index: number, c: EditorCredit) => setFilm((f) => ({ ...f, credits: f.credits.map((x, i) => (i === index ? c : x)) }))
  const removeCredit = (index: number) => setFilm((f) => ({ ...f, credits: f.credits.filter((_, i) => i !== index) }))
  const addCredit = (section: Section, person: PersonRef) =>
    setFilm((f) => {
      const inSection = f.credits.filter((c) => JOBS_BY_CODE.get(c.job)?.section === section).length
      return {
        ...f,
        credits: [
          ...f.credits,
          { person, job: DEFAULT_JOB[section], creditedAs: '', character: '', billingOrder: String(inSection + 1), status: 'credited' },
        ],
      }
    })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body = {
      title: film.title,
      kind: film.kind,
      year: film.year ? Number(film.year) : undefined,
      credits: film.credits.map((c) => ({
        personId: c.person.key,
        job: c.job,
        status: c.status,
        creditedAs: c.status === 'uncredited' ? undefined : c.creditedAs || undefined,
        billingOrder: c.status === 'uncredited' || !c.billingOrder ? undefined : Number(c.billingOrder),
        character: JOBS_BY_CODE.get(c.job)?.section === 'cast' ? c.character || undefined : undefined,
      })),
    }
    const res = await fetch(film.key ? `/api/films/${film.key}` : '/api/films', {
      method: film.key ? 'PUT' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const out = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return setError(out.error ?? `Could not save (HTTP ${res.status})`)
    router.push(`/f/${out.key}`)
    router.refresh()
  }

  return (
    <form onSubmit={save}>
      <div className="fields">
        <label>
          Original title
          <input required value={film.title} onChange={(e) => setFilm({ ...film, title: e.target.value })} />
        </label>
        <label>
          Kind
          <select value={film.kind} onChange={(e) => setFilm({ ...film, kind: e.target.value as EditorFilm['kind'] })}>
            <option value="feature">Feature</option>
            <option value="short">Short</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label>
          Year
          <input inputMode="numeric" placeholder="e.g. 2026" value={film.year} onChange={(e) => setFilm({ ...film, year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
        </label>
      </div>

      {(['cast', 'crew', 'company', 'thanks'] as Section[]).map((section) => (
        <div className="editor-section" key={section}>
          <h2>{SECTION_TITLES[section]}</h2>
          {bySection[section].length > 0 && (
            <div className="credit-rows" style={{ marginBottom: 10 }}>
              <div className="credit-head">
                <span>Name</span>
                <span>Job</span>
                <span>{section === 'cast' ? 'Character' : ''}</span>
                <span>Credited as</span>
                <span>Order</span>
                <span>Screen credit</span>
                <span />
              </div>
              {bySection[section].map(({ credit, index }) => (
                <CreditRow key={index} credit={credit} onChange={(c) => setCredit(index, c)} onRemove={() => removeCredit(index)} />
              ))}
            </div>
          )}
          <PersonPicker section={section} onPick={(p) => addCredit(section, p)} />
        </div>
      ))}

      <div className="sticky-save row">
        <button className="button" disabled={busy}>
          {busy ? 'Signing…' : film.key ? 'Save new version' : 'Register film'}
        </button>
        {film.key && (
          <button type="button" className="button button-ghost" onClick={() => router.push(`/f/${film.key}`)}>
            Cancel
          </button>
        )}
        <span className="muted small">Every save is a new, signed version. Earlier versions stay available.</span>
        {error && <p className="error">{error}</p>}
      </div>
    </form>
  )
}
