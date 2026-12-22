// The signed-in user's films: list them, or register a new one.
import { createFilm, listFilmsOf, publicFilm, validateFilm } from '@/lib/films'
import { json, readJson, withUser } from '@/lib/http'

export async function GET() {
  return withUser(async (userId) => {
    const list = await listFilmsOf(userId)
    return json(list.map((f) => publicFilm(f._id, f.currentVersion, f.current, f.updatedAt, f.currentVersion)))
  })
}

export async function POST(req: Request) {
  return withUser(async (userId) => {
    const data = await validateFilm(await readJson(req))
    const film = await createFilm(userId, data)
    return json(publicFilm(film._id, 1, film.current, film.createdAt, 1), 201)
  })
}
