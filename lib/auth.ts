// BetterAuth: email and password sign-up and sign-in, users and sessions kept in MongoDB.
import { betterAuth } from 'better-auth'
import { mongodbAdapter } from 'better-auth/adapters/mongodb'
import { headers } from 'next/headers'

import { PUBLIC_URL } from './config'
import { db } from './db'

const secret = process.env.BETTER_AUTH_SECRET
// Checked when the server runs, not while `next build` loads the modules.
if (!secret && process.env.NODE_ENV === 'production' && process.env.NEXT_PHASE !== 'phase-production-build') throw new Error('BETTER_AUTH_SECRET must be set in production')

export const auth = betterAuth({
  appName: 'Utopia Film Registry',
  baseURL: PUBLIC_URL,
  secret: secret ?? 'film-registry-dev-secret-change-me-film-registry',
  trustedOrigins: [PUBLIC_URL],
  // No client: a standalone MongoDB (as in docker-compose.yml) has no transactions
  database: mongodbAdapter(db),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
  },
})

/** The signed-in user for this request, or null. */
export async function currentUser() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user ?? null
}
