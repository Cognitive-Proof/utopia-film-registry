// Settings from the environment. Nothing here hard-codes the registry's own origin.
import path from 'node:path'

/** The registry's public origin, without a trailing slash: film URLs, the issuer DID and the certificate SAN come from it. */
export const PUBLIC_URL = (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3300}`).replace(/\/$/, '')

export const MONGODB_URI = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27033/film-registry'

/** Where the development issuer key and development CA are kept when ISSUER_KEY is not set. */
export const DATA_DIR = process.env.DATA_DIR ?? path.join(process.cwd(), 'data')

/**
 * The record's credential type and vocabulary. These are identifiers, fixed whatever origin the registry runs at,
 * so the published context and shape (and their digests) are the same in every environment.
 */
export const CANONICAL_ORIGIN = 'https://film-registry.utopia-world.dev'
export const RECORD_TYPE_IRI = `${CANONICAL_ORIGIN}/credentials/FilmRecord/v1`
export const RECORD_CONTEXT_URL = `${CANONICAL_ORIGIN}/contexts/FilmRecord/v1.jsonld`
export const RECORD_SHAPE_URL = `${CANONICAL_ORIGIN}/shapes/FilmRecord/v1.ttl`
export const VC_V2_CONTEXT_URL = 'https://www.w3.org/ns/credentials/v2'

export const filmUrl = (key: string) => `${PUBLIC_URL}/f/${key}`
export const versionUrl = (key: string, version: number) => `${filmUrl(key)}/v/${version}`
export const personUrl = (key: string) => `${PUBLIC_URL}/p/${key}`
