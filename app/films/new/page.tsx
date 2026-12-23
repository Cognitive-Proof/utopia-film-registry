import { redirect } from 'next/navigation'

import { FilmEditor } from '@/app/components/film-editor'
import { currentUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function NewFilm() {
  if (!(await currentUser())) redirect('/login?next=/films/new')
  return (
    <>
      <h1>Register a film</h1>
      <p className="lede">
        Give the film its title, then add its cast and crew. Registering gives the film a permanent URL to put in its C2PA
        manifests, and a signed record you can download.
      </p>
      <FilmEditor initial={{ title: '', kind: 'feature', year: '', credits: [] }} />
    </>
  )
}
