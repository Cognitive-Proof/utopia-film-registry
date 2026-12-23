// The signed video, for whoever signed it, until it is deleted (7 days).
import { NotFound } from '@/lib/films'
import { withUser } from '@/lib/http'
import { getVideo } from '@/lib/signing/store'

export async function GET(_req: Request, { params }: { params: Promise<{ key: string; id: string }> }) {
  const { id } = await params
  return withUser(async (userId) => {
    const video = await getVideo(userId, id)
    if (!video) throw new NotFound('This file is gone: signed files are kept for 7 days.')
    const ascii = video.filename.replace(/[^\x20-\x7e]|["\\%]/g, '_')
    return new Response(video.body, {
      headers: {
        'content-type': video.format,
        'content-length': String(video.size),
        'content-disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(video.filename)}`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  })
}
