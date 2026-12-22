// MongoDB: BetterAuth's users and sessions, and the registry's films, film versions and people.
import { MongoClient, type Collection } from 'mongodb'

import { MONGODB_URI } from './config'
import type { Section } from './jobs'

export type CreditStatus = 'credited' | 'uncredited' | 'unknown'
export type FilmKind = 'feature' | 'short' | 'other'
export type PartyKind = 'person' | 'organization'

/** A person or organization that can be credited. Shared by every film in the registry. */
export type Person = {
  _id: string // the key in /p/{key}
  kind: PartyKind
  name: string
  createdBy: string
  createdAt: Date
}

/** One credit as a version stores it: the person's name is copied in, so a later rename doesn't change history. */
export type Credit = {
  personId: string
  personName: string
  personKind: PartyKind
  job: string
  section: Section
  creditedAs?: string
  character?: string
  billingOrder?: number
  status: CreditStatus
}

export type FilmData = {
  title: string
  kind: FilmKind
  year?: number
  credits: Credit[]
}

/** The film: its permanent key and owner. Its contents live in versions; `current` is a copy of the latest. */
export type Film = {
  _id: string // the key in /f/{key}
  ownerId: string
  currentVersion: number
  current: FilmData
  createdAt: Date
  updatedAt: Date
}

/** One saved version. Never changed after it is written. `record` is its signed VC-JWT. */
export type FilmVersion = {
  _id: string // `${filmId}:${version}`
  filmId: string
  version: number
  data: FilmData
  record: string
  createdBy: string
  createdAt: Date
}

type Db = { client: MongoClient; ready: Promise<void> }
const g = globalThis as typeof globalThis & { __filmRegistryDb?: Db }

function open(): Db {
  const client = new MongoClient(MONGODB_URI)
  const db = client.db()
  const ready = (async () => {
    await client.connect()
    await db.collection('films').createIndex({ ownerId: 1, updatedAt: -1 })
    await db.collection('films').createIndex({ updatedAt: -1 })
    await db.collection('films').createIndex({ 'current.credits.personId': 1 })
    await db.collection('filmVersions').createIndex({ filmId: 1, version: 1 }, { unique: true })
    await db.collection('people').createIndex({ name: 1 })
  })()
  return { client, ready }
}

// One client per process, kept across hot reloads in development.
const state = (g.__filmRegistryDb ??= open())

export const mongo = state.client
export const db = mongo.db()
export const films: Collection<Film> = db.collection<Film>('films')
export const filmVersions: Collection<FilmVersion> = db.collection<FilmVersion>('filmVersions')
export const people: Collection<Person> = db.collection<Person>('people')

/** Resolves once the client is connected and the indexes exist. */
export const dbReady = () => state.ready
