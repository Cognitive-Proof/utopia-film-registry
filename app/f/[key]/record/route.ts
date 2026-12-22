import { recordResponse } from '@/lib/record-response'

export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  return recordResponse(req, (await params).key)
}
