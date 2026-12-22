// Content negotiation for film URLs: /f/{key} and /f/{key}/v/{n} are pages for a browser and JSON for a client
// that asks for application/json. The URL in a manifest stays the same either way.
import { NextResponse, type NextRequest } from 'next/server'

export function proxy(req: NextRequest) {
  const accept = req.headers.get('accept') ?? ''
  const wantsJson = /application\/(ld\+)?json/.test(accept) && !accept.includes('text/html')
  if (!wantsJson) return NextResponse.next()
  const url = req.nextUrl.clone()
  url.pathname = `/api/public${url.pathname}`
  return NextResponse.rewrite(url)
}

export const config = {
  matcher: ['/f/:key', '/f/:key/v/:n'],
}
