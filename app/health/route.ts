import { dbReady } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET() {
  await dbReady()
  return Response.json({ ok: true })
}
