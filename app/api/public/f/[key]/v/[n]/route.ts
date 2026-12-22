// /f/{key}/v/{n} as JSON.
import { publicFilm } from '@/lib/films'
import { json, problem } from '@/lib/http'
import { loadFilmVersion } from '@/lib/public'

export async function GET(_req: Request, { params }: { params: Promise<{ key: string; n: string }> }) {
  const { key, n } = await params
  const found = await loadFilmVersion(key, n)
  if (!found) return problem(404, 'No such film version')
  const { film, version } = found
  return json(publicFilm(key, version.version, version.data, version.createdAt, film.currentVersion), 200, { vary: 'Accept' })
}
