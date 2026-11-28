// @vitest-environment jsdom

import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { getAllAttemptsOrThrow } from '@/core/scoring/attemptStore'
import { DATA_MODEL_VERSION_STORAGE_KEY, readDataModelVersion } from './dataModelVersion'

vi.mock('react-dom/client', async importOriginal => {
  const client = await importOriginal<typeof import('react-dom/client')>()
  return { ...client, createRoot: vi.fn(client.createRoot) }
})

vi.mock('@/app/settings/usePwaUpdate', () => ({
  usePwaUpdate: () => ({ needRefresh: false, checking: false }),
}))

afterEach(() => {
  act(() => vi.mocked(createRoot).mock.results[0]?.value.unmount())
  vi.restoreAllMocks()
  window.localStorage.clear()
  document.body.replaceChildren()
})

it('starts ordinary attempt persistence only after the initial marker write succeeds', async () => {
  const container = document.createElement('div')
  container.id = 'root'
  document.body.append(container)

  let blockMarkerWrite = true
  const setItem = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (blockMarkerWrite && key === DATA_MODEL_VERSION_STORAGE_KEY) throw new Error('marker write blocked')
    setItem.call(this, key, value)
  })
  const openDb = vi.spyOn(indexedDB, 'open')

  await act(async () => { await import('../main') })

  expect(openDb).not.toHaveBeenCalled()
  expect(readDataModelVersion()).toBe(0)
  expect(container.querySelector('main')).toBeNull()
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('marker write blocked')

  blockMarkerWrite = false
  await act(async () => { container.querySelector('button')!.click() })

  expect(readDataModelVersion()).toBe(1)
  expect(container.querySelector('main')).not.toBeNull()
  expect(openDb).toHaveBeenCalledTimes(1)
  await getAllAttemptsOrThrow()
})
