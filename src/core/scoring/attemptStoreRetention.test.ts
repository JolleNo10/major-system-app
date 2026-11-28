import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { DAY_MS } from './scoring'
import {
  addAttemptRaw, addAttemptRawOrThrow, getAttemptsForKey, HISTORY_MAX, HISTORY_RETENTION_DAYS,
} from './attemptStore'

let testKey = 0

function uniqueKey(prefix: string): string {
  testKey += 1
  return `${prefix}:${testKey}`
}

async function addAttempts(key: string, count: number, at: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await addAttemptRaw(key, { at: at + index, ok: true, ms: 100 })
  }
}

describe('attempt history retention policy', () => {
  it('strictly appends a record while preserving historical and arbitrary metadata', async () => {
    const key = uniqueKey('strict-append')
    await addAttemptRawOrThrow(key, {
      at: 10,
      ok: true,
      ms: 100,
      evidenceKind: 'recall',
      attemptType: 'historical-import',
      localDate: '2024-01-02',
      custom: { source: 'migration' },
    } as Parameters<typeof addAttemptRawOrThrow>[1] & Record<string, unknown>)

    await expect(getAttemptsForKey(key)).resolves.toEqual([expect.objectContaining({
      at: 10,
      ok: true,
      ms: 100,
      evidenceKind: 'recall',
      attemptType: 'historical-import',
      localDate: '2024-01-02',
      custom: { source: 'migration' },
    })])
  })

  it('propagates a write failure only through the strict append API', async () => {
    const invalidAttempt = {
      at: undefined,
      ok: true,
      ms: 100,
    } as unknown as Parameters<typeof addAttemptRawOrThrow>[1]

    await expect(addAttemptRawOrThrow(uniqueKey('strict-failure'), invalidAttempt))
      .rejects.toBeDefined()
    await expect(addAttemptRaw(uniqueKey('best-effort-failure'), invalidAttempt)).resolves.toBeUndefined()
  })

  it('prunes an attempt older than the retention window', async () => {
    const key = uniqueKey('age')
    const now = Date.now()
    await addAttemptRaw(key, {
      at: now - (HISTORY_RETENTION_DAYS + 1) * DAY_MS,
      ok: true,
      ms: 100,
    })
    await addAttemptRaw(key, { at: now, ok: true, ms: 100 })

    expect(await getAttemptsForKey(key)).toHaveLength(1)
  })

  it('removes the oldest attempt after the 201st write', async () => {
    const key = uniqueKey('cap')
    const now = Date.now()
    await addAttempts(key, HISTORY_MAX + 1, now)

    const attempts = await getAttemptsForKey(key)
    expect(attempts).toHaveLength(HISTORY_MAX)
    expect(attempts.some(attempt => attempt.at === now)).toBe(false)
  })
})
