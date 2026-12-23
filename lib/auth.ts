// Better Auth, with one way in: Utopia ID (https://id.utopia-world.dev), through the generic OAuth plugin. A filmmaker
// signs in by presenting their Citizen Card from a wallet. No passwords, no sign-up form.
//
// The registry asks only for `openid` and `profile`: the name shown as the film's owner. Utopia ID gives each citizen a
// subject of their own at this registry, the same whatever wallet they use. The Citizen Card has no email and Better
// Auth needs one, so each filmmaker gets <sub>@id.utopia-world.dev, marked unverified. Nothing is ever sent to it.
//
// FAKE_LOGIN (localhost only, never in production: see lib/config.ts) turns on email and password as well, for tests.
import { betterAuth } from 'better-auth'
import { mongodbAdapter } from 'better-auth/adapters/mongodb'
import { genericOAuth } from 'better-auth/plugins/generic-oauth'
import { headers } from 'next/headers'

import { FAKE_LOGIN, PUBLIC_URL, UTOPIA_ID } from './config'
import { db } from './db'

export const PROVIDER_ID = 'utopia-id'
export const SCOPES = ['openid', 'profile']

const secret = process.env.BETTER_AUTH_SECRET
// Checked when the server runs, not while `next build` loads the modules.
const running = process.env.NODE_ENV === 'production' && process.env.NEXT_PHASE !== 'phase-production-build'
if (running && !secret) throw new Error('BETTER_AUTH_SECRET must be set in production')
if (running && !UTOPIA_ID.clientSecret) throw new Error('UTOPIA_ID_CLIENT_SECRET must be set in production')
if (!UTOPIA_ID.clientSecret && !running && process.env.NEXT_PHASE !== 'phase-production-build') {
  console.warn('UTOPIA_ID_CLIENT_SECRET is not set: signing in with Utopia ID will fail' + (FAKE_LOGIN ? ' (FAKE_LOGIN still works)' : ''))
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** Utopia ID's claims → a registry user. */
export function userFrom(profile: Record<string, unknown>) {
  const sub = text(profile.sub)
  if (!sub) throw new Error('Utopia ID sent no subject')
  return {
    name: [text(profile.given_name), text(profile.family_name)].filter(Boolean).join(' ') || 'Filmmaker',
    email: `${sub}@id.utopia-world.dev`,
    emailVerified: false,
  }
}

export const auth = betterAuth({
  appName: 'Utopia Film Registry',
  baseURL: PUBLIC_URL,
  secret: secret ?? 'film-registry-dev-secret-change-me-film-registry',
  trustedOrigins: [PUBLIC_URL],
  // No client: Firestore's MongoDB compatibility, and a standalone MongoDB, have no transactions
  database: mongodbAdapter(db),
  emailAndPassword: FAKE_LOGIN ? { enabled: true, minPasswordLength: 8, autoSignIn: true } : { enabled: false },
  // Browsers share localhost's cookies between ports, and the other Utopia apps use Better Auth too
  advanced: { cookiePrefix: 'utopia-film-registry' },
  // The name comes from the Citizen Card at each sign-in; nobody types it
  disabledPaths: ['/update-user'],
  account: { accountLinking: { enabled: false } },
  plugins: [
    genericOAuth({
      config: [
        {
          providerId: PROVIDER_ID,
          name: 'Utopia ID',
          discoveryUrl: `${UTOPIA_ID.issuer}/.well-known/openid-configuration`,
          requireIdTokenVerification: true,
          clientId: UTOPIA_ID.clientId,
          // Utopia ID authenticates every app by its secret (client_secret_post)
          clientSecret: UTOPIA_ID.clientSecret ?? '',
          scopes: SCOPES,
          pkce: true,
          overrideUserInfo: true,
          mapProfileToUser: (profile) => userFrom(profile),
        },
      ],
    }),
  ],
})

/** The signed-in user for this request, or null. */
export async function currentUser() {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user ?? null
}
