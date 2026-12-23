import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'

import { SignVideo } from '@/app/components/sign-video'
import { currentUser } from '@/lib/auth'
import { filmUrl } from '@/lib/config'
import { getFilm } from '@/lib/films'

export const dynamic = 'force-dynamic'

export default async function SignPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const user = await currentUser()
  if (!user) redirect(`/login?next=/films/${key}/sign`)
  const film = await getFilm(key)
  if (!film || film.ownerId !== user.id) notFound()
  return (
    <>
      <h1>Sign a video of {film.current.title}</h1>
      <p className="muted" style={{ maxWidth: 640 }}>
        The signed file says that it belongs to <Link href={`/f/${key}`}>{filmUrl(key)}</Link>, and that you signed off on it with your wallet. The
        picture and sound don&apos;t change.
      </p>
      <SignVideo filmKey={key} />
    </>
  )
}
