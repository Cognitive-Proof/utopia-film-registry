import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { FilmView } from '@/app/components/film-view'
import { currentUser } from '@/lib/auth'
import { loadFilmVersion } from '@/lib/public'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ key: string; n: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { key, n } = await params
  const found = await loadFilmVersion(key, n)
  return { title: found ? `${found.version.data.title} (v${found.version.version}) · Utopia Film Registry` : 'Not found' }
}

export default async function FilmVersionPage({ params }: Props) {
  const { key, n } = await params
  const found = await loadFilmVersion(key, n)
  if (!found) notFound()
  const user = await currentUser()
  return <FilmView film={found.film} version={found.version} isOwner={user?.id === found.film.ownerId} />
}
