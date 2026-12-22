import Link from 'next/link'
import { notFound } from 'next/navigation'

import { filmsCrediting, getPerson } from '@/lib/films'
import { JOBS_BY_CODE } from '@/lib/jobs'

export const dynamic = 'force-dynamic'

export default async function PersonPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const person = await getPerson(key)
  if (!person) notFound()
  const list = await filmsCrediting(key)
  return (
    <>
      <span className="pill">{person.kind}</span>
      <h1>{person.name}</h1>
      <h2>Films</h2>
      {list.length === 0 ? (
        <p className="muted">Not credited on any registered film yet.</p>
      ) : (
        <table className="credits-table">
          <thead>
            <tr>
              <th>Film</th>
              <th>Credits</th>
            </tr>
          </thead>
          <tbody>
            {list.map((f) => (
              <tr key={f._id}>
                <td>
                  <Link href={`/f/${f._id}`}>{f.current.title}</Link>
                  {f.current.year ? <span className="muted"> ({f.current.year})</span> : null}
                </td>
                <td>
                  {f.current.credits
                    .filter((c) => c.personId === key)
                    .map((c) => (JOBS_BY_CODE.get(c.job)?.label ?? c.job) + (c.character ? ` (${c.character})` : ''))
                    .join(', ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  )
}
