// The FilmRecord v1 JSON-LD context. Immutable: a change means v2.
import { readFile } from 'node:fs/promises'
import path from 'node:path'

export const dynamic = 'force-static'

export async function GET() {
  const body = await readFile(path.join(process.cwd(), 'vocab', 'FilmRecord-v1.jsonld'))
  return new Response(body, { headers: { 'content-type': 'application/ld+json', 'cache-control': 'public, max-age=31536000, immutable' } })
}
