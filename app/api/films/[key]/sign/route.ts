// Starts signing a video into one of the signed-in user's films: a multipart form with `file` and, when the browser
// could make one, `thumbnail` (JPEG).
import { getFilm, InputError, NotFound } from '@/lib/films'
import { json, problem, withUser } from '@/lib/http'
import { Busy, MAX_VIDEO_BYTES, startJob } from '@/lib/signing/jobs'

export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params
  return withUser(async (userId) => {
    const film = await getFilm(key)
    if (!film || film.ownerId !== userId) throw new NotFound('No such film')
    // Before reading any of it. The form adds a little to the file and its thumbnail.
    const length = Number(req.headers.get('content-length'))
    if (!length) return problem(411, 'The upload has no length')
    if (length > MAX_VIDEO_BYTES + 512 * 1024) return problem(413, 'The file is larger than 20 MB')
    const form = await req.formData().catch(() => {
      throw new InputError('The upload is not a form')
    })
    const file = form.get('file')
    const thumbnail = form.get('thumbnail')
    if (!(file instanceof File)) throw new InputError('Choose a video')
    try {
      const job = await startJob(userId, film, {
        name: file.name,
        bytes: Buffer.from(await file.arrayBuffer()),
        thumbnail: thumbnail instanceof File && thumbnail.size ? Buffer.from(await thumbnail.arrayBuffer()) : undefined,
      })
      return json(job, 201)
    } catch (e) {
      if (e instanceof Busy) return problem(503, e.message)
      throw e
    }
  })
}
