// People and organizations that can be credited: search them, or add one.
import { createPerson, publicPerson, searchPeople } from '@/lib/films'
import { json, readJson, withUser } from '@/lib/http'

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get('q') ?? ''
  return withUser(async () => json((await searchPeople(q.slice(0, 100))).map(publicPerson)))
}

export async function POST(req: Request) {
  return withUser(async (userId) => json(publicPerson(await createPerson(userId, await readJson(req))), 201))
}
