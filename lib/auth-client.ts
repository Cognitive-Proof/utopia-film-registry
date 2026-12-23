'use client'

import { createAuthClient } from 'better-auth/react'

// Same origin: Better Auth is served at /api/auth
export const authClient = createAuthClient()
export const { useSession, signIn, signUp, signOut } = authClient

/** Off to Utopia ID, and back to `callbackURL`. Returns a message if it can't start. */
export async function signInWithUtopiaId(callbackURL = '/films'): Promise<string | undefined> {
  const { error } = await authClient.signIn.social({ provider: 'utopia-id', callbackURL, errorCallbackURL: '/login' })
  return error ? 'Utopia ID is not answering. Please try again in a moment.' : undefined
}
