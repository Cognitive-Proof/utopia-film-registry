// Public reads of a film: the current version or a numbered one. Used by pages, JSON and record downloads.
import { getFilm, getVersion } from './films'

/** The film and the requested version (the current one when `n` is undefined), or null. */
export async function loadFilmVersion(key: string, n?: string) {
  const film = await getFilm(key)
  if (!film) return null
  const version = n === undefined ? film.currentVersion : /^\d{1,9}$/.test(n) ? Number(n) : NaN
  const v = await getVersion(key, version)
  return v ? { film, version: v } : null
}
