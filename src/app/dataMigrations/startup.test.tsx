// @vitest-environment jsdom

import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAllAttemptsOrThrow } from '@/core/scoring/attemptStore'
import { DATA_MODEL_VERSION_STORAGE_KEY, readDataModelVersion } from './dataModelVersion'
import { RESTORE_MARKER_KEY } from '@/app/backup/restore'

vi.mock('react-dom/client', async importOriginal => {
  const client = await importOriginal<typeof import('react-dom/client')>()
  return { ...client, createRoot: vi.fn(client.createRoot) }
})

beforeEach(() => {
  vi.stubGlobal('__BUILD_TIME__', '2026-01-01T00:00:00.000Z')
  vi.stubGlobal('__BUILD_COMMIT__', 'test')
  vi.stubGlobal('__APP_VERSION__', 'test')
})

afterEach(() => {
  act(() => vi.mocked(createRoot).mock.results[0]?.value.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.mocked(createRoot).mockClear()
  vi.resetModules()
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

it('runs manual update recovery through the coordinator while newer data keeps startup blocked', async () => {
  const container = document.createElement('div')
  container.id = 'root'
  document.body.append(container)
  localStorage.setItem(DATA_MODEL_VERSION_STORAGE_KEY, '4')
  const getItem = vi.spyOn(Storage.prototype, 'getItem')
  const setItem = vi.spyOn(Storage.prototype, 'setItem')
  const openDb = vi.spyOn(indexedDB, 'open')

  const initial = Object.assign(new EventTarget(), { state: 'activated' })
  const replacement = Object.assign(new EventTarget(), { state: 'installed', postMessage: vi.fn() })
  const registration = Object.assign(new EventTarget(), {
    active: initial,
    waiting: null as typeof replacement | null,
    update: vi.fn(async () => undefined).mockRejectedValueOnce(new Error('offline')),
  })
  const serviceWorkers = Object.assign(new EventTarget(), {
    controller: initial,
    getRegistration: vi.fn(async () => registration),
    register: vi.fn(),
  })
  const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: serviceWorkers })
  const { __setPwaReloadForTests, __resetPwaUpdateForTests } = await import('../settings/usePwaUpdate')
  const reload = vi.fn()
  __setPwaReloadForTests(reload)

  try {
    await act(async () => { await import('../main') })

    const check = container.querySelector('button')!
    const status = () => container.querySelector('[role="status"]')?.textContent
    expect(check.textContent?.trim()).toBe('Check for updates')
    expect(status()).toBe('Not checked')
    expect(serviceWorkers.getRegistration).toHaveBeenCalledOnce()
    expect(serviceWorkers.register).not.toHaveBeenCalled()
    expect(registration.update).not.toHaveBeenCalled()

    await act(async () => { check.click() })
    expect(status()).toBe('Check/update failed')
    expect(container.textContent).toContain('Could not contact the update service.')
    expect(check.disabled).toBe(false)

    await act(async () => { check.click() })
    expect(registration.update).toHaveBeenCalledTimes(2)
    expect(status()).toContain('No update is currently available')
    expect(check.disabled).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    expect(container.querySelector('main')).toBeNull()

    act(() => {
      registration.waiting = replacement
      registration.dispatchEvent(new Event('updatefound'))
    })
    expect(status()).toBe('Update ready')

    await act(async () => { check.click() })
    expect(status()).toContain('Applying update')
    expect(check.disabled).toBe(true)
    expect(replacement.postMessage).toHaveBeenCalledOnce()
    expect(replacement.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(reload).not.toHaveBeenCalled()

    await act(async () => {
      registration.waiting = null
      registration.active = replacement
      serviceWorkers.controller = replacement
      serviceWorkers.dispatchEvent(new Event('controllerchange'))
      replacement.state = 'activated'
      replacement.dispatchEvent(new Event('statechange'))
    })
    expect(reload).toHaveBeenCalledOnce()
    expect(container.querySelector('main')).toBeNull()
    expect(getItem).not.toHaveBeenCalledWith('major-settings')
    expect(openDb).not.toHaveBeenCalled()
    expect(setItem).not.toHaveBeenCalled()
    expect(readDataModelVersion()).toBe(4)
  } finally {
    __resetPwaUpdateForTests()
    if (originalServiceWorker) Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker)
    else Reflect.deleteProperty(navigator, 'serviceWorker')
  }
})

it('blocks normal startup and feature mounting while restore is pending', async () => {
  const container = document.createElement('div')
  container.id = 'root'
  document.body.append(container)
  localStorage.setItem(RESTORE_MARKER_KEY, '1')
  const openDb = vi.spyOn(indexedDB, 'open')

  await act(async () => { await import('../main') })

  expect(container.textContent).toContain('A restore was interrupted or is waiting to finish.')
  expect(container.textContent).toContain('Close other Memo tabs before continuing.')
  expect(container.querySelector('main')).toBeNull()
  expect(container.querySelector('input[type="file"]')).not.toBeNull()
  expect(openDb).not.toHaveBeenCalled()
  expect(readDataModelVersion()).toBe(0)
})
