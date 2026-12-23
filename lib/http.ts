// Small helpers shared by the route handlers.
import { NextResponse } from 'next/server'

import { currentUser } from './auth'
import { InputError, NotFound } from './films'
import { IssuerNotCertified } from './identity'
import { ClaimSignerNotReady } from './signing/pki'

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  NextResponse.json(body, { status, headers })

export const problem = (status: number, message: string) => json({ error: message }, status)

/** Runs a handler for a signed-in user and turns InputError / NotFound / a missing certificate into 400 / 404 / 503. */
export async function withUser(fn: (userId: string) => Promise<Response>): Promise<Response> {
  const user = await currentUser()
  if (!user) return problem(401, 'Sign in first')
  try {
    return await fn(user.id)
  } catch (e) {
    if (e instanceof InputError) return problem(400, e.message)
    if (e instanceof NotFound) return problem(404, e.message)
    if (e instanceof IssuerNotCertified || e instanceof ClaimSignerNotReady) return problem(503, e.message)
    throw e
  }
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    throw new InputError('The request body is not JSON')
  }
}
