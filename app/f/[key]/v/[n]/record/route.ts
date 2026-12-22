import { recordResponse } from '@/lib/record-response'

export async function GET(req: Request, { params }: { params: Promise<{ key: string; n: string }> }) {
  const { key, n } = await params
  return recordResponse(req, key, n)
}
