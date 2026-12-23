// A signing in progress: where it is (the page asks every second or so), or cancel it.
import { NotFound } from '@/lib/films'
import { json, withUser } from '@/lib/http'
import { cancelJob, getJob } from '@/lib/signing/jobs'

type Ctx = { params: Promise<{ key: string; id: string }> }

export async function GET(_req: Request, { params }: Ctx) {
  const { key, id } = await params
  return withUser(async (userId) => {
    const job = getJob(userId, key, id)
    if (!job) throw new NotFound('This signing has ended. Start again.')
    return json(job, 200, { 'cache-control': 'no-store' })
  })
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const { key, id } = await params
  return withUser(async (userId) => {
    cancelJob(userId, key, id)
    return new Response(null, { status: 204 })
  })
}
