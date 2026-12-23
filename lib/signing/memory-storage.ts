// Credo's records and keys in memory. A sign-off lasts minutes and its file is in memory as well, so there is nothing
// worth keeping across a restart, and nothing about a signing is written down. Whatever is older than an hour goes.
import {
  type AgentContext,
  type BaseRecord,
  type BaseRecordConstructor,
  type DependencyManager,
  InjectionSymbols,
  JsonTransformer,
  type Kms,
  type Module,
  type Query,
  type QueryOptions,
  RecordDuplicateError,
  RecordNotFoundError,
  type StorageService,
  StorageVersionRecord,
} from '@credo-ts/core'
import type { NodeKeyManagementStorage } from '@credo-ts/node'

const MAX_AGE_MS = 60 * 60_000

/** A map that forgets what was added more than an hour ago. */
class RecentMap<V> {
  readonly #entries = new Map<string, { value: V; at: number }>()
  constructor(private readonly keep: (value: V) => boolean = () => false) {}
  get = (key: string) => this.#entries.get(key)?.value
  has = (key: string) => this.#entries.has(key)
  delete = (key: string) => this.#entries.delete(key)
  values = () => [...this.#entries.values()].map((e) => e.value)
  set(key: string, value: V) {
    const old = this.#entries.get(key)
    this.#entries.set(key, { value, at: old?.at ?? Date.now() })
    for (const [k, e] of this.#entries) if (Date.now() - e.at > MAX_AGE_MS && !this.keep(e.value)) this.#entries.delete(k)
  }
}

type Stored = { type: string; id: string; json: string; tags: Record<string, unknown> }

/** Tag queries as Askar answers them: equality, with an array tag holding every item asked for, and $and, $or, $not. */
export function matches(tags: Record<string, unknown>, query: Record<string, unknown>): boolean {
  return Object.entries(query).every(([name, wanted]) => {
    if (name === '$and') return (wanted as Record<string, unknown>[]).every((q) => matches(tags, q))
    if (name === '$or') return (wanted as Record<string, unknown>[]).some((q) => matches(tags, q))
    if (name === '$not') return !matches(tags, wanted as Record<string, unknown>)
    if (wanted === undefined || wanted === null) return true
    const held = tags[name]
    if (Array.isArray(wanted)) return Array.isArray(held) && wanted.every((w) => held.includes(w))
    return held === wanted
  })
}

export class MemoryStorageService<T extends BaseRecord> implements StorageService<T> {
  readonly supportsCursorPagination = false
  readonly #records = new RecentMap<Stored>((r) => r.type === StorageVersionRecord.type)

  #store(record: T) {
    record.updatedAt = new Date()
    const tags = JSON.parse(JSON.stringify(record.getTags())) as Record<string, unknown>
    this.#records.set(`${record.type}:${record.id}`, { type: record.type, id: record.id, json: JsonTransformer.serialize(record), tags })
  }
  #load(stored: Stored, recordClass: BaseRecordConstructor<T>): T {
    const record = JsonTransformer.deserialize(stored.json, recordClass)
    record.id = stored.id
    record.replaceTags(structuredClone(stored.tags) as never)
    return record
  }
  #missing = (type: string, id: string) => new RecordNotFoundError(`record with id ${id} not found.`, { recordType: type })

  async save(_: AgentContext, record: T) {
    if (this.#records.has(`${record.type}:${record.id}`)) throw new RecordDuplicateError(`Record with id ${record.id} already exists`, { recordType: record.type })
    this.#store(record)
  }
  async update(_: AgentContext, record: T) {
    if (!this.#records.has(`${record.type}:${record.id}`)) throw this.#missing(record.type, record.id)
    this.#store(record)
  }
  async delete(_: AgentContext, record: T) {
    if (!this.#records.delete(`${record.type}:${record.id}`)) throw this.#missing(record.type, record.id)
  }
  async deleteById(_: AgentContext, recordClass: BaseRecordConstructor<T>, id: string) {
    if (!this.#records.delete(`${recordClass.type}:${id}`)) throw this.#missing(recordClass.type, id)
  }
  async deleteByQuery(context: AgentContext, recordClass: BaseRecordConstructor<T>, query: Query<T>) {
    const found = await this.findByQuery(context, recordClass, query)
    for (const r of found) this.#records.delete(`${r.type}:${r.id}`)
    return found.length
  }
  async getById(_: AgentContext, recordClass: BaseRecordConstructor<T>, id: string) {
    const stored = this.#records.get(`${recordClass.type}:${id}`)
    if (!stored) throw this.#missing(recordClass.type, id)
    return this.#load(stored, recordClass)
  }
  async getAll(context: AgentContext, recordClass: BaseRecordConstructor<T>) {
    return this.findByQuery(context, recordClass, {} as Query<T>)
  }
  async findByQuery(_: AgentContext, recordClass: BaseRecordConstructor<T>, query: Query<T>, options?: QueryOptions) {
    const from = options?.offset ?? 0
    return this.#records
      .values()
      .filter((r) => r.type === recordClass.type && matches(r.tags, query as Record<string, unknown>))
      .slice(from, options?.limit === undefined ? undefined : from + options.limit)
      .map((r) => this.#load(r, recordClass))
  }
}

export class MemoryStorageModule implements Module {
  readonly #storage = new MemoryStorageService<BaseRecord>()
  register(dependencyManager: DependencyManager) {
    dependencyManager.registerInstance(InjectionSymbols.StorageService, this.#storage)
  }
  // A new store starts at the current version, so Credo doesn't take it for an old one to migrate
  async onInitializeContext(agentContext: AgentContext) {
    await this.#storage.save(agentContext, new StorageVersionRecord({ storageVersion: StorageVersionRecord.frameworkStorageVersion })).catch((e) => {
      if (!(e instanceof RecordDuplicateError)) throw e
    })
  }
}

export class MemoryKeyStorage implements NodeKeyManagementStorage {
  readonly #keys = new RecentMap<Kms.KmsJwkPrivate>()
  async get(_: AgentContext, keyId: string) {
    return this.#keys.get(keyId) ?? null
  }
  async has(_: AgentContext, keyId: string) {
    return this.#keys.has(keyId)
  }
  async set(_: AgentContext, keyId: string, jwk: Kms.KmsJwkPrivate) {
    this.#keys.set(keyId, jwk)
  }
  async delete(_: AgentContext, keyId: string) {
    return this.#keys.delete(keyId)
  }
}
