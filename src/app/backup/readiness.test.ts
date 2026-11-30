// @vitest-environment jsdom

import 'fake-indexeddb/auto'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules()
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('IDBKeyRange', IDBKeyRange)
  localStorage.clear()
  localStorage.setItem('major-data-model-version', '1')
  localStorage.setItem('major-item-data', JSON.stringify({ 'enc:01': { attempts: [{ at: 1, ok: true, ms: 10 }] } }))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('fails backup readiness when the existing startup migration fails, without retrying it', async () => {
  const originalSetItem = Storage.prototype.setItem
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key === 'major-attempts-migrated') throw new Error('attempt migration marker write failed')
    return originalSetItem.call(this, key, value)
  })
  const attempts = await import('@/core/scoring/attemptStore')
  attempts.initAttempts()
  await expect(attempts.waitForAttemptReadiness()).rejects.toThrow('attempt migration marker write failed')
  await expect(attempts.getAllAttemptsOrThrow()).resolves.toEqual([
    { key: 'enc:01', at: 1, ok: true, ms: 10 },
  ])
  const markerWritesBeforeBackup = setItem.mock.calls.filter(([key]) => key === 'major-attempts-migrated').length

  const { createBackupSnapshot } = await import('./backup')
  await expect(createBackupSnapshot()).rejects.toThrow('attempt migration marker write failed')

  expect(setItem.mock.calls.filter(([key]) => key === 'major-attempts-migrated')).toHaveLength(markerWritesBeforeBackup)
})
