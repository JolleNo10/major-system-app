import { CURRENT_DATA_MODEL_VERSION } from '@/app/dataMigrations/migrationRegistry'
import { getDb, DB_SCHEMA_VERSION, reqToPromise, txDone } from '@/core/indexedDb'
import { waitForAttemptReadiness } from '@/core/scoring/attemptStore'

export const BACKUP_FORMAT = 'memo-backup'
export const BACKUP_FORMAT_VERSION = 1
export const BACKUP_STORES = ['attempts', 'mnemonics', 'pi_stories'] as const

export interface EncodedBlob {
  type: 'blob'
  mimeType: string
  base64: string
}

export interface MemoBackup {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_FORMAT_VERSION
  createdAt: string
  dataModelVersion: number
  databaseSchemaVersion: number
  localStorage: Record<string, string>
  indexedDb: Record<(typeof BACKUP_STORES)[number], unknown[]>
}

export interface BackupSnapshotDependencies {
  storage?: Storage
  readiness?: () => Promise<void>
  getDatabase?: typeof getDb
  now?: () => Date
}

function readMajorLocalStorage(storage: Storage): Record<string, string> {
  const entries: Record<string, string> = Object.create(null)
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (key?.startsWith('major-')) {
      const value = storage.getItem(key)
      if (value === null) throw new Error(`Could not read localStorage key "${key}".`)
      entries[key] = value
    }
  }
  return entries
}

function sameEntries(a: Record<string, string>, b: Record<string, string>): boolean {
  const aKeys = Object.keys(a).sort()
  const bKeys = Object.keys(b).sort()
  return aKeys.length === bKeys.length && aKeys.every((key, index) => key === bKeys[index] && a[key] === b[key])
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

async function encodeStoryImage(value: Blob): Promise<EncodedBlob> {
  return { type: 'blob', mimeType: value.type, base64: encodeBase64(new Uint8Array(await value.arrayBuffer())) }
}

function isPlainRecord(value: object): boolean {
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

async function toJsonValue(value: unknown, path: string, allowBlob = false, seen = new Set<object>()): Promise<unknown> {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Unsupported non-finite number at ${path}.`)
    return value
  }
  if (typeof value !== 'object') throw new Error(`Unsupported value at ${path}: ${typeof value}.`)
  if (value instanceof Blob) {
    if (!allowBlob) throw new Error(`Unsupported Blob value at ${path}.`)
    return encodeStoryImage(value)
  }
  if (seen.has(value)) throw new Error(`Unsupported cyclic value at ${path}.`)
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      const arrayKeys = Reflect.ownKeys(value).filter(key => key !== 'length' && !(typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < value.length))
      if (arrayKeys.length > 0) throw new Error(`Unsupported array properties at ${path}.`)
      const result: unknown[] = []
      for (let index = 0; index < value.length; index += 1) {
        if (!(index in value)) throw new Error(`Unsupported sparse array at ${path}[${index}].`)
        result.push(await toJsonValue(value[index], `${path}[${index}]`, false, seen))
      }
      return result
    }
    if (!isPlainRecord(value)) throw new Error(`Unsupported object value at ${path}.`)
    const ownKeys = Reflect.ownKeys(value)
    if (ownKeys.some(key => typeof key !== 'string')) throw new Error(`Unsupported symbol property at ${path}.`)
    if (ownKeys.some(key => !Object.getOwnPropertyDescriptor(value, key)?.enumerable)) throw new Error(`Unsupported hidden property at ${path}.`)
    const result: Record<string, unknown> = Object.create(null)
    for (const [key, entry] of Object.entries(value)) {
      if (entry === undefined) throw new Error(`Unsupported undefined value at ${path}.${key}.`)
      result[key] = await toJsonValue(entry, `${path}.${key}`, allowBlob && key === 'image', seen)
    }
    return result
  } finally {
    seen.delete(value)
  }
}

async function serializeRecords(
  records: Record<(typeof BACKUP_STORES)[number], unknown[]>,
): Promise<Record<(typeof BACKUP_STORES)[number], unknown[]>> {
  const result = {} as Record<(typeof BACKUP_STORES)[number], unknown[]>
  for (const store of BACKUP_STORES) {
    result[store] = []
    for (let index = 0; index < records[store].length; index += 1) {
      result[store].push(await toJsonValue(records[store][index], `indexedDb.${store}[${index}]`, store !== 'attempts'))
    }
  }
  return result
}

export async function createBackupSnapshot(dependencies: BackupSnapshotDependencies = {}): Promise<MemoBackup> {
  const storage = dependencies.storage ?? window.localStorage
  await (dependencies.readiness ?? waitForAttemptReadiness)()
  const localStorageBefore = readMajorLocalStorage(storage)
  const db = await (dependencies.getDatabase ?? getDb)()
  const storeNames = Array.from(db.objectStoreNames).sort()
  const expectedNames = [...BACKUP_STORES].sort()
  if (db.version !== DB_SCHEMA_VERSION || storeNames.length !== expectedNames.length || storeNames.some((name, index) => name !== expectedNames[index])) {
    throw new Error(`Unexpected database schema (version ${db.version}; stores: ${storeNames.join(', ') || 'none'}).`)
  }

  const tx = db.transaction([...BACKUP_STORES], 'readonly')
  const done = txDone(tx)
  const pending = Object.fromEntries(BACKUP_STORES.map(name => [name, reqToPromise(tx.objectStore(name).getAll())])) as Record<(typeof BACKUP_STORES)[number], Promise<unknown[]>>
  let attempts: unknown[]
  let mnemonics: unknown[]
  let piStories: unknown[]
  try {
    ;[attempts, mnemonics, piStories] = await Promise.all([pending.attempts, pending.mnemonics, pending.pi_stories])
    await done
  } catch (error) {
    await done.catch(() => undefined)
    throw error
  }
  const indexedDb = await serializeRecords({ attempts, mnemonics, pi_stories: piStories })
  const localStorageAfter = readMajorLocalStorage(storage)
  if (!sameEntries(localStorageBefore, localStorageAfter)) {
    throw new Error('localStorage changed while the backup snapshot was being collected. Please try again.')
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt: (dependencies.now ?? (() => new Date()))().toISOString(),
    dataModelVersion: CURRENT_DATA_MODEL_VERSION,
    databaseSchemaVersion: DB_SCHEMA_VERSION,
    localStorage: localStorageBefore,
    indexedDb,
  }
}

export async function createBackupJson(dependencies: BackupSnapshotDependencies = {}): Promise<string> {
  const snapshot = await createBackupSnapshot(dependencies)
  return JSON.stringify(snapshot, null, 2)
}

export async function downloadBackupFile(
  json: string,
  dependencies: { document?: Document; url?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>; now?: () => Date } = {},
): Promise<void> {
  const documentRef = dependencies.document ?? document
  const urlApi = dependencies.url ?? URL
  const date = (dependencies.now ?? (() => new Date()))().toISOString().slice(0, 10)
  const blob = new Blob([json], { type: 'application/json' })
  const objectUrl = urlApi.createObjectURL(blob)
  const link = documentRef.createElement('a')
  link.href = objectUrl
  link.download = `memo-backup-${date}.json`
  link.style.display = 'none'
  try {
    documentRef.body.append(link)
    link.click()
  } finally {
    link.remove()
    urlApi.revokeObjectURL(objectUrl)
  }
}
