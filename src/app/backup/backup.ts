import { CURRENT_DATA_MODEL_VERSION } from '@/app/dataMigrations/migrationRegistry'
import { DATA_MODEL_VERSION_STORAGE_KEY, readDataModelVersion } from '@/app/dataMigrations/dataModelVersion'
import { DB_SCHEMA_VERSION, getDb, reqToPromise, txDone } from '@/core/indexedDb'
import { waitForAttemptReadiness } from '@/core/scoring/attemptStore'

export const BACKUP_FORMAT = 'memo-backup'
export const BACKUP_FORMAT_VERSION = 2
export const BACKUP_STORES = ['attempts', 'mnemonics', 'pi_stories'] as const

/** Reserved v2 marker, recognized only in a story record's top-level image field. */
export const ENCODED_BLOB_TAG = '$memoBackupBlobV2'

export interface EncodedBlob {
  [ENCODED_BLOB_TAG]: true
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

function getCompatibleDataModelVersion(snapshot: Record<string, string>): number {
  if (!Object.prototype.hasOwnProperty.call(snapshot, DATA_MODEL_VERSION_STORAGE_KEY)) {
    throw new Error('The saved data-model version is missing; the application data is not verified for this version.')
  }
  // Use the app's parser so malformed markers retain its established version-0 meaning.
  const version = readDataModelVersion({
    getItem: key => snapshot[key] ?? null,
    setItem: () => { throw new Error('Backup version validation is read-only.') },
  })
  if (version !== CURRENT_DATA_MODEL_VERSION) {
    throw new Error(`Saved data-model version ${version} is incompatible with this application (version ${CURRENT_DATA_MODEL_VERSION}).`)
  }
  return version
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
  return {
    [ENCODED_BLOB_TAG]: true,
    mimeType: value.type,
    base64: encodeBase64(new Uint8Array(await value.arrayBuffer())),
  }
}

function isPlainRecord(value: object): boolean {
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertSupportedNumber(value: number, path: string): void {
  if (!Number.isFinite(value) || Object.is(value, -0)
    || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
    throw new Error(`Unsupported number that cannot round-trip losslessly at ${path}.`)
  }
  const encoded = JSON.stringify(value)
  if (encoded === undefined || !Object.is(JSON.parse(encoded), value)) {
    throw new Error(`Unsupported number that cannot round-trip losslessly at ${path}.`)
  }
}

async function toJsonValue(value: unknown, path: string, seen = new Set<object>()): Promise<unknown> {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    assertSupportedNumber(value, path)
    return value
  }
  if (typeof value !== 'object') throw new Error(`Unsupported value at ${path}: ${typeof value}.`)
  if (value instanceof Blob) throw new Error(`Unsupported Blob value at ${path}.`)
  if (seen.has(value)) throw new Error(`Unsupported cyclic value at ${path}.`)
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      const arrayKeys = Reflect.ownKeys(value).filter(key => key !== 'length'
        && !(typeof key === 'string' && /^(0|[1-9]\d*)$/.test(key) && Number(key) < value.length))
      if (arrayKeys.length > 0) throw new Error(`Unsupported array properties at ${path}.`)
      const result: unknown[] = []
      for (let index = 0; index < value.length; index += 1) {
        if (!(index in value)) throw new Error(`Unsupported sparse array at ${path}[${index}].`)
        result.push(await toJsonValue(value[index], `${path}[${index}]`, seen))
      }
      return result
    }
    if (!isPlainRecord(value)) throw new Error(`Unsupported object value at ${path}.`)
    const ownKeys = Reflect.ownKeys(value)
    if (ownKeys.some(key => typeof key !== 'string')) throw new Error(`Unsupported symbol property at ${path}.`)
    if (ownKeys.some(key => !Object.getOwnPropertyDescriptor(value, key)?.enumerable)) {
      throw new Error(`Unsupported hidden property at ${path}.`)
    }
    const result: Record<string, unknown> = Object.create(null)
    for (const [key, entry] of Object.entries(value)) {
      if (entry === undefined) throw new Error(`Unsupported undefined value at ${path}.${key}.`)
      result[key] = await toJsonValue(entry, `${path}.${key}`, seen)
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
      const record = records[store][index]
      if (!record || typeof record !== 'object' || Array.isArray(record) || !isPlainRecord(record)) {
        throw new Error(`Unsupported record at indexedDb.${store}[${index}].`)
      }
      const ownKeys = Reflect.ownKeys(record)
      if (ownKeys.some(key => typeof key !== 'string')
        || ownKeys.some(key => !Object.getOwnPropertyDescriptor(record, key)?.enumerable)) {
        throw new Error(`Unsupported hidden or symbol property at indexedDb.${store}[${index}].`)
      }
      const encodedRecord: Record<string, unknown> = Object.create(null)
      for (const [key, value] of Object.entries(record)) {
        const path = `indexedDb.${store}[${index}].${key}`
        if (value === undefined) throw new Error(`Unsupported undefined value at ${path}.`)
        const isStoryImage = (store === 'mnemonics' || store === 'pi_stories') && key === 'image'
        if (isStoryImage && value instanceof Blob) {
          encodedRecord[key] = await encodeStoryImage(value)
          continue
        }
        if (isStoryImage && value !== null && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, ENCODED_BLOB_TAG)) {
          throw new Error(`Ambiguous reserved Blob marker at ${path}.`)
        }
        encodedRecord[key] = await toJsonValue(value, path)
      }
      result[store].push(encodedRecord)
    }
  }
  return result
}

export async function createBackupSnapshot(dependencies: BackupSnapshotDependencies = {}): Promise<MemoBackup> {
  const storage = dependencies.storage ?? window.localStorage
  await (dependencies.readiness ?? waitForAttemptReadiness)()
  const localStorageBefore = readMajorLocalStorage(storage)
  const dataModelVersion = getCompatibleDataModelVersion(localStorageBefore)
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
    dataModelVersion,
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
