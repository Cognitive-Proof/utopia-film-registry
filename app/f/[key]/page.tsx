import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { FilmView } from '@/app/components/film-view'
import { currentUser } from '@/lib/auth'
import { loadFilmVersion } from '@/lib/public'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ key: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await loadFilmVersion((await params).key)
  return { title: found ? `${found.version.data.title} · Utopia Film Registry` : 'Not found' }
}

export default async function FilmPage({ params }: Props) {
  const found = await loadFilmVersion((await params).key)
  if (!found) notFound()
  const user = await currentUser()
  return <FilmView film={found.film} version={found.version} isOwner={user?.id === found.film.ownerId} />
}
