// One of the signed-in user's films: read it for editing, or save a new version.
import { getFilm, NotFound, publicFilm, updateFilm, validateFilm } from '@/lib/films'
import { json, readJson, withUser } from '@/lib/http'

type Ctx = { params: Promise<{ key: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  const { key } = await params
  return withUser(async (userId) => {
    const film = await getFilm(key)
    if (!film || film.ownerId !== userId) throw new NotFound('No such film')
    return json(publicFilm(key, film.currentVersion, film.current, film.updatedAt, film.currentVersion))
  })
}

export async function PUT(req: Request, { params }: Ctx) {
  const { key } = await params
  return withUser(async (userId) => {
    const data = await validateFilm(await readJson(req))
    const film = await updateFilm(userId, key, data)
    return json(publicFilm(key, film.currentVersion, film.current, film.updatedAt, film.currentVersion))
  })
}
