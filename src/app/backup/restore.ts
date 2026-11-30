import { BACKUP_FORMAT, BACKUP_STORES, ENCODED_BLOB_TAG } from './backup'
import { DATA_MODEL_VERSION_STORAGE_KEY, readDataModelVersion } from '@/app/dataMigrations/dataModelVersion'
import { CURRENT_DATA_MODEL_VERSION } from '@/app/dataMigrations/migrationRegistry'
import { DB_SCHEMA_VERSION, getDb, txDone } from '@/core/indexedDb'
import { reservePwaDataOperation } from '@/app/settings/usePwaUpdate'

export const RESTORE_MARKER_KEY = 'memo-restore-in-progress'
const V1_BLOB_TAG = '$memoBackupBlobV1'
const LEGACY_BLOB_TAG = 'type'

export interface ValidatedBackup {
  createdAt: string
  localStorage: Record<string, string>
  indexedDb: Record<(typeof BACKUP_STORES)[number], Record<string, unknown>[]>
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
}

function decodeBase64(value: unknown, path: string): Uint8Array {
  if (typeof value !== 'string' || value.length % 4 !== 0
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error(`Invalid base64 image data at ${path}.`)
  }
  try {
    const decoded = atob(value)
    const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0))
    if (btoa(decoded) !== value) throw new Error('non-canonical')
    return bytes
  } catch {
    throw new Error(`Invalid base64 image data at ${path}.`)
  }
}

function assertJsonValue(value: unknown, path: string): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || Object.is(value, -0) || Number.isInteger(value) && !Number.isSafeInteger(value)) {
      throw new Error("Unsupported number at " + path + ".")
    }
    return
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertJsonValue(entry, path + "[" + index + "]"))
    return
  }
  if (!record(value)) throw new Error("Invalid stored value at " + path + ".")
  for (const [key, entry] of Object.entries(value)) assertJsonValue(entry, path + "." + key)
}

function decodeImage(value: unknown, version: number, path: string): unknown {
  if (!record(value)) return value
  const ownsV2Tag = Object.prototype.hasOwnProperty.call(value, ENCODED_BLOB_TAG)
  const ownsV1Tag = Object.prototype.hasOwnProperty.call(value, V1_BLOB_TAG)
  const isLegacyV1Blob = version === 1 && value[LEGACY_BLOB_TAG] === 'blob'
  if (!ownsV2Tag && !ownsV1Tag && !isLegacyV1Blob) return value
  if (Number(ownsV2Tag) + Number(ownsV1Tag) + Number(isLegacyV1Blob) !== 1) {
    throw new Error('Malformed reserved Blob representation at ' + path + '.')
  }
  const expectedMarker = version === 2 ? ENCODED_BLOB_TAG : isLegacyV1Blob ? LEGACY_BLOB_TAG : V1_BLOB_TAG
  const expectedValue = expectedMarker === LEGACY_BLOB_TAG ? 'blob' : true
  const expectedKeys = expectedMarker === LEGACY_BLOB_TAG
    ? [LEGACY_BLOB_TAG, 'mimeType', 'base64']
    : [expectedMarker, 'mimeType', 'base64']
  if ((expectedMarker !== ENCODED_BLOB_TAG && ownsV2Tag) || (expectedMarker !== V1_BLOB_TAG && ownsV1Tag)
    || value[expectedMarker] !== expectedValue || Object.keys(value).length !== expectedKeys.length
    || Object.keys(value).some(key => !expectedKeys.includes(key)) || typeof value.mimeType !== 'string') {
    throw new Error('Malformed reserved Blob representation at ' + path + '.')
  }
  const bytes = decodeBase64(value.base64, path)
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  return new Blob([buffer], { type: value.mimeType })
}
function idbKey(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0
    || typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0)
}

export function validateBackup(value: unknown): ValidatedBackup {
  const envelopeKeys = ['format', 'version', 'createdAt', 'dataModelVersion', 'databaseSchemaVersion', 'localStorage', 'indexedDb']
  if (!record(value) || Object.keys(value).length !== envelopeKeys.length
    || Object.keys(value).some(key => !envelopeKeys.includes(key))
    || value.format !== BACKUP_FORMAT || (value.version !== 1 && value.version !== 2)) {
    throw new Error('This is not a supported Memo backup file.')
  }
  if (typeof value.createdAt !== 'string' || !Number.isFinite(Date.parse(value.createdAt))) {
    throw new Error('The backup date is missing or invalid.')
  }
  if (value.dataModelVersion !== CURRENT_DATA_MODEL_VERSION || value.databaseSchemaVersion !== DB_SCHEMA_VERSION) {
    throw new Error('This backup uses an incompatible Memo data or database version.')
  }
  if (!record(value.localStorage) || !record(value.indexedDb)
    || Object.keys(value.indexedDb).length !== BACKUP_STORES.length
    || BACKUP_STORES.some(name => !Object.prototype.hasOwnProperty.call(value.indexedDb, name))) {
    throw new Error('The backup is missing or contains unsupported stored data.')
  }
  const localStorage: Record<string, string> = Object.create(null)
  for (const [key, entry] of Object.entries(value.localStorage)) {
    if (!key.startsWith('major-') || typeof entry !== 'string') throw new Error(`Invalid localStorage entry "${key}".`)
    localStorage[key] = entry
  }
  if (!Object.prototype.hasOwnProperty.call(localStorage, DATA_MODEL_VERSION_STORAGE_KEY)) {
    throw new Error('The backup is missing its data-model version marker.')
  }
  const modelStorage = {
    getItem: (key: string) => localStorage[key] ?? null,
    setItem: () => { throw new Error('Backup validation is read-only.') },
  }
  if (readDataModelVersion(modelStorage) !== CURRENT_DATA_MODEL_VERSION) {
    throw new Error('The backup data-model marker is incompatible.')
  }
  if (localStorage['major-attempts-migrated'] !== '1') {
    throw new Error('The backup has unresolved historical attempt migration state.')
  }

  const indexedDb = {} as ValidatedBackup['indexedDb']
  for (const store of BACKUP_STORES) {
    const source = value.indexedDb[store]
    if (!Array.isArray(source)) throw new Error(`The backup is missing indexedDb.${store}.`)
    const rows: Record<string, unknown>[] = []
    const keys = new Set<string>()
    for (let index = 0; index < source.length; index += 1) {
      const item = source[index]
      if (!record(item)) throw new Error(`Invalid record at indexedDb.${store}[${index}].`)
      const row = { ...item }
      for (const [key, entry] of Object.entries(row)) {
        if ((store === 'mnemonics' || store === 'pi_stories') && key === 'image') continue
        assertJsonValue(entry, 'indexedDb.' + store + '[' + index + '].' + key)
      }
      if (store === 'mnemonics') {
        if (typeof row.targetId !== 'string' || !row.targetId) throw new Error(`Invalid mnemonic identity at indexedDb.${store}[${index}].`)
        if (Object.prototype.hasOwnProperty.call(row, 'image')) {
          const path = `indexedDb.${store}[${index}].image`
          const image = decodeImage(row.image, value.version, path)
          if (!(image instanceof Blob)) assertJsonValue(image, path)
          row.image = image
        }
      } else if (store === 'pi_stories') {
        if (typeof row.seg !== 'number' || !Number.isSafeInteger(row.seg) || row.seg < 0) throw new Error(`Invalid story identity at indexedDb.${store}[${index}].`)
        if (Object.prototype.hasOwnProperty.call(row, 'image')) {
          const path = `indexedDb.${store}[${index}].image`
          const image = decodeImage(row.image, value.version, path)
          if (!(image instanceof Blob)) assertJsonValue(image, path)
          row.image = image
        }
      } else if (!Object.prototype.hasOwnProperty.call(row, 'id') || !idbKey(row.id)) {
        throw new Error(`Invalid or missing attempt identity at indexedDb.${store}[${index}].`)
      }
      const key = store === 'mnemonics' ? row.targetId : store === 'pi_stories' ? row.seg : row.id
      if (key !== undefined) {
        const serialized = `${typeof key}:${String(key)}`
        if (keys.has(serialized)) throw new Error(`Duplicate identity at indexedDb.${store}[${index}].`)
        keys.add(serialized)
      }
      rows.push(row)
    }
    indexedDb[store] = rows
  }
  return { createdAt: value.createdAt, localStorage, indexedDb }
}

export function readRestoreMarker(storage: Storage = window.localStorage): boolean {
  return storage.getItem(RESTORE_MARKER_KEY) !== null
}

export function markRestoreInProgress(storage: Storage = window.localStorage): void {
  storage.setItem(RESTORE_MARKER_KEY, '1')
}

export async function restoreBackupJson(
  json: string,
  dependencies: { storage?: Storage; getDatabase?: typeof getDb; reserve?: typeof reservePwaDataOperation; reservation?: () => void; onRestored?: () => void } = {},
): Promise<void> {
  let release = dependencies.reservation
  try {
    let parsed: unknown
    try { parsed = JSON.parse(json) } catch { throw new Error('The selected file is not valid JSON.') }
    const backup = validateBackup(parsed)
    const storage = dependencies.storage ?? window.localStorage
    if (!readRestoreMarker(storage)) throw new Error('Restore was not marked as in progress. Start again from Settings.')
    if (!release) {
      release = (dependencies.reserve ?? reservePwaDataOperation)() ?? undefined
      if (!release) throw new Error('A PWA update or restart is in progress. Try restoring again when it finishes.')
    }
    const db = await (dependencies.getDatabase ?? getDb)()
    if (db.version !== DB_SCHEMA_VERSION || db.objectStoreNames.length !== BACKUP_STORES.length || BACKUP_STORES.some(name => !db.objectStoreNames.contains(name))) {
      throw new Error('The local database schema is incompatible with this backup.')
    }
    const tx = db.transaction([...BACKUP_STORES], 'readwrite')
    const done = txDone(tx)
    try {
      for (const name of BACKUP_STORES) {
        const store = tx.objectStore(name)
        store.clear()
        for (const item of backup.indexedDb[name]) store.put(item)
      }
    } catch (error) {
      try { tx.abort() } catch { /* The transaction may already have aborted. */ }
      await done.catch(() => undefined)
      throw error
    }
    await done

    const keys: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (key?.startsWith('major-')) keys.push(key)
    }
    for (const key of keys) storage.removeItem(key)
    for (const [key, entry] of Object.entries(backup.localStorage)) storage.setItem(key, entry)
    storage.removeItem(RESTORE_MARKER_KEY)
    dependencies.onRestored?.()
  } finally {
    release?.()
  }
}
export async function readBackupFile(file: File): Promise<{ json: string; backup: ValidatedBackup }> {
  const json = await file.text()
  let value: unknown
  try { value = JSON.parse(json) } catch { throw new Error('The selected file is not valid JSON.') }
  return { json, backup: validateBackup(value) }
}

export interface RestoreHandoff {
  json: string
  releaseReservation: () => void
}

export function replaceWithRestoreStartup(
  json: string,
  dependencies: { storage?: Storage; reserve?: typeof reservePwaDataOperation; dispatch?: (handoff: RestoreHandoff) => void } = {},
): void {
  const releaseReservation = (dependencies.reserve ?? reservePwaDataOperation)()
  if (!releaseReservation) throw new Error('A PWA update or restart is in progress. Try restoring again when it finishes.')
  try {
    markRestoreInProgress(dependencies.storage)
    const handoff = { json, releaseReservation }
    if (dependencies.dispatch) dependencies.dispatch(handoff)
    else window.dispatchEvent(new CustomEvent<RestoreHandoff>('memo-restore-start', { detail: handoff }))
  } catch (error) {
    releaseReservation()
    throw error
  }
}
