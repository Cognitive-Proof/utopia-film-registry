// The VC-JWT record of a film version as an HTTP response. ?download=1 saves it as a file.
import { RECORD_MEDIA_TYPE } from './record'
import { loadFilmVersion } from './public'

export async function recordResponse(req: Request, key: string, n?: string): Promise<Response> {
  const found = await loadFilmVersion(key, n)
  if (!found) return new Response('No such film version\n', { status: 404, headers: { 'content-type': 'text/plain' } })
  const { version } = found
  const headers: Record<string, string> = {
    'content-type': RECORD_MEDIA_TYPE,
    'x-film-version': String(version.version),
    // A numbered version never changes; the current record does whenever the film is saved.
    'cache-control': n === undefined ? 'no-cache' : 'public, max-age=31536000, immutable',
  }
  if (new URL(req.url).searchParams.has('download')) {
    headers['content-disposition'] = `attachment; filename="film-${key}-v${version.version}.jwt"`
  }
  return new Response(version.record, { headers })
}
