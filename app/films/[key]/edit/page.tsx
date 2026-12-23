import { notFound, redirect } from 'next/navigation'

import { FilmEditor } from '@/app/components/film-editor'
import { currentUser } from '@/lib/auth'
import { getFilm } from '@/lib/films'

export const dynamic = 'force-dynamic'

export default async function EditFilm({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const user = await currentUser()
  if (!user) redirect(`/login?next=/films/${key}/edit`)
  const film = await getFilm(key)
  if (!film || film.ownerId !== user.id) notFound()
  const d = film.current
  return (
    <>
      <h1>Edit {d.title}</h1>
      <p className="muted">
        Saving makes version {film.currentVersion + 1}. The film&apos;s URL stays the same.
      </p>
      <FilmEditor
        initial={{
          key,
          title: d.title,
          kind: d.kind,
          year: d.year ? String(d.year) : '',
          credits: d.credits.map((c) => ({
            person: { key: c.personId, name: c.personName, kind: c.personKind },
            job: c.job,
            creditedAs: c.creditedAs ?? '',
            character: c.character ?? '',
            billingOrder: c.billingOrder ? String(c.billingOrder) : '',
            status: c.status,
          })),
        }}
      />
    </>
  )
}
