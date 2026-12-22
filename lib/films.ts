// Films, their versions and the people they credit. Every save of a film writes a new, signed version.
import { randomInt } from 'node:crypto'

import { MongoServerError } from 'mongodb'

import { filmUrl, personUrl, versionUrl } from './config'
import {
  dbReady,
  films,
  filmVersions,
  people,
  type Credit,
  type CreditStatus,
  type Film,
  type FilmData,
  type FilmKind,
  type FilmVersion,
  type PartyKind,
  type Person,
} from './db'
import { JOBS_BY_CODE } from './jobs'
import { registryAssertion, signRecord } from './record'

export class InputError extends Error {}
export class NotFound extends Error {}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz' // base58: no 0/O/I/l

/** A random key for a URL: 10 base58 characters (about 58 bits). */
export function newKey(length = 10): string {
  let s = ''
  for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)]
  return s
}

const KEY_RE = /^[1-9A-HJ-NP-Za-km-z]{6,32}$/
export const isKey = (s: string) => KEY_RE.test(s)

const MAX_TEXT = 300
const MAX_CREDITS = 1000

function text(v: unknown, what: string, required: true): string
function text(v: unknown, what: string, required?: false): string | undefined
function text(v: unknown, what: string, required = false): string | undefined {
  if (v === undefined || v === null || v === '') {
    if (required) throw new InputError(`${what} is required`)
    return undefined
  }
  if (typeof v !== 'string') throw new InputError(`${what} must be text`)
  const t = v.trim().replace(/\s+/g, ' ')
  if (!t) {
    if (required) throw new InputError(`${what} is required`)
    return undefined
  }
  if (t.length > MAX_TEXT) throw new InputError(`${what} is longer than ${MAX_TEXT} characters`)
  return t
}

function integer(v: unknown, what: string, min: number, max: number): number | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const n = typeof v === 'string' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
    throw new InputError(`${what} must be a whole number from ${min} to ${max}`)
  }
  return n
}

export type CreditInput = {
  personId: string
  job: string
  creditedAs?: string
  character?: string
  billingOrder?: number
  status?: CreditStatus
}

export type FilmInput = { title: string; kind: FilmKind; year?: number; credits: CreditInput[] }

/** Checks a film as submitted and fills each credit in from the job vocabulary and the people collection. */
export async function validateFilm(body: unknown): Promise<FilmData> {
  if (!body || typeof body !== 'object') throw new InputError('Expected a JSON object')
  const b = body as Record<string, unknown>
  const title = text(b.title, 'Title', true)
  const kind = b.kind ?? 'feature'
  if (kind !== 'feature' && kind !== 'short' && kind !== 'other') throw new InputError('Kind must be feature, short or other')
  const year = integer(b.year, 'Year', 1800, 2200)
  const raw = b.credits ?? []
  if (!Array.isArray(raw)) throw new InputError('Credits must be a list')
  if (raw.length > MAX_CREDITS) throw new InputError(`At most ${MAX_CREDITS} credits`)

  const ids = [...new Set(raw.map((c) => (c && typeof c === 'object' ? (c as CreditInput).personId : undefined)))]
  if (ids.some((id) => typeof id !== 'string' || !isKey(id))) throw new InputError('Every credit needs a person from the registry')
  const found = new Map((await people.find({ _id: { $in: ids as string[] } }).toArray()).map((p) => [p._id, p]))

  const credits: Credit[] = raw.map((c: CreditInput, i): Credit => {
    const n = `Credit ${i + 1}`
    const person = found.get(c.personId)
    if (!person) throw new InputError(`${n}: that person is not in the registry`)
    const job = JOBS_BY_CODE.get(c.job)
    if (!job) throw new InputError(`${n}: unknown job "${String(c.job)}"`)
    const status = c.status ?? 'credited'
    if (status !== 'credited' && status !== 'uncredited' && status !== 'unknown') throw new InputError(`${n}: unknown status`)
    const creditedAs = text(c.creditedAs, `${n}: credited as`)
    const billingOrder = integer(c.billingOrder, `${n}: billing order`, 1, 100_000)
    const character = text(c.character, `${n}: character`)
    if (status === 'uncredited' && (creditedAs || billingOrder !== undefined)) {
      throw new InputError(`${n}: uncredited work has no printed name or billing order`)
    }
    if (character && job.section !== 'cast') throw new InputError(`${n}: only cast credits name a character`)
    return {
      personId: person._id,
      personName: person.name,
      personKind: person.kind,
      job: job.code,
      section: job.section,
      status,
      ...(creditedAs ? { creditedAs } : {}),
      ...(character ? { character } : {}),
      ...(billingOrder !== undefined ? { billingOrder } : {}),
    }
  })
  return { title, kind, ...(year !== undefined ? { year } : {}), credits }
}

/** Writes version `version` of a film, signed. Fails with a duplicate-key error if that version already exists. */
async function writeVersion(filmId: string, version: number, data: FilmData, userId: string, now: Date): Promise<FilmVersion> {
  const record = await signRecord(filmId, version, data, now)
  const doc: FilmVersion = { _id: `${filmId}:${version}`, filmId, version, data, record, createdBy: userId, createdAt: now }
  await filmVersions.insertOne(doc)
  return doc
}

export async function createFilm(userId: string, data: FilmData): Promise<Film> {
  await dbReady()
  for (let attempt = 0; ; attempt++) {
    const key = newKey()
    const now = new Date()
    const film: Film = { _id: key, ownerId: userId, currentVersion: 1, current: data, createdAt: now, updatedAt: now }
    // The signed version first, so a film never exists without one. A taken key fails on its version _id.
    try {
      if (await films.findOne({ _id: key }, { projection: { _id: 1 } })) continue
      await writeVersion(key, 1, data, userId, now)
      await films.insertOne(film)
    } catch (e) {
      if (e instanceof MongoServerError && e.code === 11000 && attempt < 5) continue
      throw e
    }
    return film
  }
}

/** Saves a new version of a film the user owns. */
export async function updateFilm(userId: string, key: string, data: FilmData): Promise<Film> {
  await dbReady()
  for (let attempt = 0; ; attempt++) {
    const film = await films.findOne({ _id: key, ownerId: userId })
    if (!film) throw new NotFound('No such film')
    const version = film.currentVersion + 1
    const now = new Date()
    try {
      await writeVersion(key, version, data, userId, now)
    } catch (e) {
      // Someone saved the same version first: read again and take the next number.
      if (e instanceof MongoServerError && e.code === 11000 && attempt < 5) continue
      throw e
    }
    await films.updateOne(
      { _id: key, currentVersion: { $lt: version } },
      { $set: { currentVersion: version, current: data, updatedAt: now } },
    )
    return { ...film, currentVersion: version, current: data, updatedAt: now }
  }
}

export async function getFilm(key: string) {
  if (!isKey(key)) return null
  await dbReady()
  return films.findOne({ _id: key })
}

export async function getVersion(key: string, version: number) {
  if (!isKey(key) || !Number.isInteger(version) || version < 1) return null
  await dbReady()
  return filmVersions.findOne({ _id: `${key}:${version}` })
}

export async function listVersions(key: string) {
  await dbReady()
  return filmVersions
    .find({ filmId: key }, { projection: { version: 1, createdAt: 1 } })
    .sort({ version: -1 })
    .toArray()
}

export async function listFilmsOf(userId: string) {
  await dbReady()
  return films.find({ ownerId: userId }).sort({ updatedAt: -1 }).limit(500).toArray()
}

export async function recentFilms(limit = 12) {
  await dbReady()
  return films.find({}).sort({ updatedAt: -1 }).limit(limit).toArray()
}

export async function filmsCrediting(personId: string) {
  await dbReady()
  return films.find({ 'current.credits.personId': personId }).sort({ updatedAt: -1 }).limit(500).toArray()
}

export async function createPerson(userId: string, body: unknown): Promise<Person> {
  await dbReady()
  const b = (body ?? {}) as Record<string, unknown>
  const name = text(b.name, 'Name', true)
  const kind: PartyKind = b.kind === 'organization' ? 'organization' : 'person'
  for (let attempt = 0; ; attempt++) {
    const person: Person = { _id: newKey(), kind, name, createdBy: userId, createdAt: new Date() }
    try {
      await people.insertOne(person)
      return person
    } catch (e) {
      if (e instanceof MongoServerError && e.code === 11000 && attempt < 5) continue
      throw e
    }
  }
}

export async function searchPeople(q: string, limit = 20) {
  await dbReady()
  const t = q.trim()
  const filter = t ? { name: { $regex: t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } } : {}
  return people.find(filter).sort({ name: 1 }).limit(limit).toArray()
}

export async function getPerson(key: string) {
  if (!isKey(key)) return null
  await dbReady()
  return people.findOne({ _id: key })
}

/** A film version as public JSON. */
export function publicFilm(key: string, version: number, data: FilmData, createdAt: Date, currentVersion: number) {
  return {
    id: filmUrl(key),
    key,
    version,
    currentVersion,
    versionUrl: versionUrl(key, version),
    record: `${versionUrl(key, version)}/record`,
    savedAt: createdAt.toISOString(),
    title: data.title,
    kind: data.kind,
    ...(data.year !== undefined ? { year: data.year } : {}),
    credits: data.credits.map((c) => ({
      section: c.section,
      job: c.job,
      person: { id: personUrl(c.personId), key: c.personId, kind: c.personKind, name: c.personName },
      status: c.status,
      ...(c.creditedAs ? { creditedAs: c.creditedAs } : {}),
      ...(c.character ? { character: c.character } : {}),
      ...(c.billingOrder !== undefined ? { billingOrder: c.billingOrder } : {}),
    })),
    'cawg.registry': registryAssertion(key),
  }
}

export const publicPerson = (p: Person) => ({ id: personUrl(p._id), key: p._id, kind: p.kind, name: p.name })
