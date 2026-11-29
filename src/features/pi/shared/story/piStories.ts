import { getDb, hasIdb, reqToPromise, txDone } from '@/core/indexedDb'

const STORY_STORE = 'mnemonics'
const LEGACY_STORE = 'pi_stories'
const PI_TARGET_PREFIX = 'pi:segment:'

export interface PiStory {
  seg: number
  text: string
  image: Blob | null
  updatedAt: number
}

type StoredStory = Omit<PiStory, 'seg'> & { targetId: string }

function targetIdFor(seg: number): string {
  return `${PI_TARGET_PREFIX}${seg}`
}

function isStorySegment(seg: unknown): seg is number {
  return typeof seg === 'number' && Number.isSafeInteger(seg) && seg >= 0
}

function segmentFrom(targetId: string): number | null {
  if (!targetId.startsWith(PI_TARGET_PREFIX)) return null
  const suffix = targetId.slice(PI_TARGET_PREFIX.length)
  if (!/^\d+$/.test(suffix)) return null
  const seg = Number(suffix)
  return isStorySegment(seg) ? seg : null
}

// Backups have accepted leading zeros in target IDs. Only look for those keys
// when resolving an older spelling of a segment's target ID.
function paddedTargetRange(): IDBKeyRange {
  return IDBKeyRange.bound(`${PI_TARGET_PREFIX}00`, `${PI_TARGET_PREFIX}1`, false, true)
}

export async function getStory(seg: number): Promise<PiStory | null> {
  if (!hasIdb || !isStorySegment(seg)) return null
  try {
    const db = await getDb()
    const canonicalStore = () => db.transaction(STORY_STORE).objectStore(STORY_STORE)
    try {
      let record: StoredStory | undefined = await reqToPromise(canonicalStore().get(targetIdFor(seg)))
      if (!record) {
        const keys = await reqToPromise(canonicalStore().getAllKeys(paddedTargetRange()))
        const alternate = keys.find(key => typeof key === 'string' && segmentFrom(key) === seg)
        if (alternate !== undefined) record = await reqToPromise(canonicalStore().get(alternate))
      }
      if (record) {
        const { text, image, updatedAt } = record
        return { seg, text, image, updatedAt }
      }
    } catch {
      // The interactive read can still recover from the independent legacy store.
    }

    const store = db.transaction(LEGACY_STORE).objectStore(LEGACY_STORE)
    return (await reqToPromise(store.get(seg)) as PiStory | undefined) ?? null
  } catch {
    return null
  }
}

async function readStories(mode: 'strict' | 'best-effort'): Promise<Array<[number, StoredStory]>> {
  if (!hasIdb) throw new Error('IndexedDB is unavailable')
  const db = await getDb()
  // A semicolon sorts immediately after the namespace's final colon.
  const range = IDBKeyRange.bound(PI_TARGET_PREFIX, 'pi:segment;', false, true)
  // Export reads a single snapshot. Indicators can still use a readable store
  // when the other fails.
  const snapshot = mode === 'strict' ? db.transaction([STORY_STORE, LEGACY_STORE]) : null
  const read = async (name: typeof STORY_STORE | typeof LEGACY_STORE, keys?: IDBKeyRange) => {
    try {
      const tx = snapshot ?? db.transaction(name)
      return await reqToPromise(tx.objectStore(name).getAll(keys))
    } catch (err) {
      if (mode === 'strict') throw err
      return []
    }
  }
  const [canonical, legacy]: [StoredStory[], PiStory[], void | undefined] = await Promise.all([
    read(STORY_STORE, range),
    read(LEGACY_STORE),
    snapshot ? txDone(snapshot) : undefined,
  ])

  const bySegment = new Map<number, StoredStory>()
  for (const record of canonical) {
    const seg = segmentFrom(record.targetId)
    if (seg !== null && (!bySegment.has(seg) || record.targetId === targetIdFor(seg))) {
      bySegment.set(seg, record)
    }
  }
  for (const { seg, text, image, updatedAt } of legacy) {
    if (isStorySegment(seg) && !bySegment.has(seg)) bySegment.set(seg, { targetId: targetIdFor(seg), text, image, updatedAt })
  }
  return [...bySegment].sort(([left], [right]) => left - right)
}

export async function getStorySegs(): Promise<number[]> {
  try {
    const stories = await readStories('best-effort')
    return stories.filter(([, { text, image }]) => text.trim() || image).map(([seg]) => seg)
  } catch {
    return []
  }
}

async function writeImportedStory(record: StoredStory, seg: number): Promise<void> {
  if (!hasIdb) throw new Error('IndexedDB is unavailable')
  const db = await getDb()
  const tx = db.transaction(STORY_STORE, 'readwrite')
  const store = tx.objectStore(STORY_STORE)
  const canonicalId = targetIdFor(seg)
  const canonical = store.get(canonicalId)
  canonical.onsuccess = () => {
    if (canonical.result) {
      store.put({ ...record, targetId: canonicalId })
      return
    }
    const keys = store.getAllKeys(paddedTargetRange())
    keys.onsuccess = () => {
      const preferred = keys.result.find(key => typeof key === 'string' && segmentFrom(key) === seg)
      store.put({ ...record, targetId: typeof preferred === 'string' ? preferred : record.targetId })
    }
  }
  try {
    await txDone(tx)
  } catch (err) {
    throw err ?? new Error('Story import was aborted')
  }
}

async function writeStory(record: StoredStory): Promise<void> {
  if (!hasIdb) throw new Error('IndexedDB is unavailable')
  const db = await getDb()
  const tx = db.transaction(STORY_STORE, 'readwrite')
  tx.objectStore(STORY_STORE).put(record)
  await txDone(tx)
}

export async function putStory(seg: number, data: Pick<PiStory, 'text' | 'image'>): Promise<void> {
  if (!isStorySegment(seg)) throw new RangeError('Invalid Pi story segment')
  const { text, image } = data
  if (!text.trim() && !image) {
    await deleteStory(seg)
    return
  }
  await writeStory({ targetId: targetIdFor(seg), text, image, updatedAt: Date.now() })
}

export async function deleteStory(seg: number): Promise<void> {
  if (!isStorySegment(seg)) throw new RangeError('Invalid Pi story segment')
  if (!hasIdb) throw new Error('IndexedDB is unavailable')
  const db = await getDb()
  const tx = db.transaction([STORY_STORE, LEGACY_STORE], 'readwrite')
  try {
    const store = tx.objectStore(STORY_STORE)
    store.delete(targetIdFor(seg))
    tx.objectStore(LEGACY_STORE).delete(seg)

    // Delete any accepted historical spelling of this segment in the same transaction.
    const paddedKeys = store.getAllKeys(paddedTargetRange())
    paddedKeys.onsuccess = () => {
      for (const key of paddedKeys.result) {
        if (typeof key === 'string' && segmentFrom(key) === seg) store.delete(key)
      }
    }
  } catch (err) {
    tx.abort()
    throw err
  }

  try {
    await txDone(tx)
  } catch (err) {
    throw err ?? new Error('Story deletion was aborted')
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const chunkSize = 32_768
  let binary = ''
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`
}

function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]*)(?:;base64)?,([\s\S]*)$/.exec(dataUrl)
  if (!match) throw new SyntaxError('Invalid image data URL')
  const mime = match[1] || 'application/octet-stream'
  let bytes: string
  try {
    bytes = atob(match[2])
  } catch {
    throw new SyntaxError('Invalid base64 image data')
  }
  const array = new Uint8Array(bytes.length)
  for (let index = 0; index < bytes.length; index++) array[index] = bytes.charCodeAt(index)
  return new Blob([array], { type: mime })
}

export async function exportStories(): Promise<Blob> {
  const stories = await readStories('strict')
  const mnemonics = await Promise.all(stories.map(async ([, { targetId, text, image }]) => ({
    targetId,
    text,
    imageDataUrl: image ? await blobToDataUrl(image) : null,
  })))
  return new Blob([JSON.stringify({ version: 1, mnemonics }, null, 2)], { type: 'application/json' })
}

interface LegacyStoryRow {
  seg: number
  text: string
  imageDataUrl?: string | null
}

function isLegacyStoryRow(row: unknown): row is LegacyStoryRow {
  if (!row || typeof row !== 'object') return false
  const entry = row as Record<string, unknown>
  return isStorySegment(entry.seg)
    && typeof entry.text === 'string'
    && (entry.imageDataUrl == null || typeof entry.imageDataUrl === 'string')
}

interface StoryBackupRow {
  targetId: string
  text: string
  imageDataUrl: string | null
  [metadata: string]: unknown
}

function isStoryBackupRow(row: unknown): row is StoryBackupRow {
  if (!row || typeof row !== 'object') return false
  const entry = row as Record<string, unknown>
  return typeof entry.targetId === 'string' && !!entry.targetId.trim()
    && typeof entry.text === 'string'
    && (entry.imageDataUrl === null
      || (typeof entry.imageDataUrl === 'string' && /^data:[^;,]*(?:;base64)?,/.test(entry.imageDataUrl)))
}

export async function importStories(json: string): Promise<number> {
  const parsed: unknown = JSON.parse(json.replace(/^\uFEFF/, ''))
  let count = 0
  if (Array.isArray(parsed)) {
    for (const row of parsed) {
      if (!isLegacyStoryRow(row)) throw new SyntaxError('Invalid story row')
      if (!row.text.trim() && !row.imageDataUrl) continue
      await putStory(row.seg, {
        text: row.text,
        image: row.imageDataUrl ? dataUrlToBlob(row.imageDataUrl) : null,
      })
      count++
    }
    return count
  }

  if (!parsed || typeof parsed !== 'object' || !('version' in parsed) || parsed.version !== 1) {
    throw new SyntaxError('Expected a version 1 mnemonic export')
  }
  if (!('mnemonics' in parsed) || !Array.isArray(parsed.mnemonics) || !parsed.mnemonics.every(isStoryBackupRow)) {
    throw new SyntaxError('Invalid mnemonic entries')
  }

  for (const { targetId, text, imageDataUrl, ...metadata } of parsed.mnemonics) {
    if (segmentFrom(targetId) === null) throw new SyntaxError('Invalid Pi mnemonic target')
    if (!text.trim() && !imageDataUrl) continue
    await writeImportedStory({
      ...metadata,
      targetId,
      text,
      image: imageDataUrl ? dataUrlToBlob(imageDataUrl) : null,
      updatedAt: Date.now(),
    }, segmentFrom(targetId)!)
    count++
  }
  return count
}
