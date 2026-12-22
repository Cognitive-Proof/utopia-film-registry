// /f/{key} as JSON (the proxy sends requests that ask for JSON here).
import { publicFilm } from '@/lib/films'
import { json, problem } from '@/lib/http'
import { loadFilmVersion } from '@/lib/public'

export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  const found = await loadFilmVersion(key)
  if (!found) return problem(404, 'No such film')
  const { film, version } = found
  return json(publicFilm(key, version.version, version.data, version.createdAt, film.currentVersion), 200, { vary: 'Accept' })
}
