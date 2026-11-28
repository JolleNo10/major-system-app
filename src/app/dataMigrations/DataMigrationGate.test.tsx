// @vitest-environment jsdom

import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isOverlayOpen } from '@/core/ui/overlayGuard'
import { DataMigrationGate, type DataMigrationGateProps } from './DataMigrationGate'
import type { AppDataMigration } from './migrationRunner'

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

function migration(fromVersion: number, migrate: () => Promise<void>): AppDataMigration {
  return { fromVersion, toVersion: fromVersion + 1, migrate }
}

function renderGate(
  stored: { value: number },
  migrations: readonly AppDataMigration[],
  overrides: Pick<DataMigrationGateProps, 'readVersion' | 'writeVersion'> = {},
): HTMLDivElement {
  const mount = document.createElement('div')
  document.body.append(mount)
  act(() => {
    root = createRoot(mount)
    root.render(
      <StrictMode>
        <DataMigrationGate
          migrations={migrations}
          readVersion={() => stored.value}
          writeVersion={version => { stored.value = version }}
          {...overrides}
        >
          <div data-testid="application-child">Application mounted</div>
        </DataMigrationGate>
      </StrictMode>,
    )
  })
  return mount
}

function deferred() {
  let resolve!: () => void
  let reject!: (error: Error) => void
  const promise = new Promise<void>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function application(view: HTMLElement) {
  return view.querySelector('[data-testid="application-child"]')
}

function retryButton(view: HTMLElement) {
  const buttons = view.querySelectorAll('button')
  expect(buttons).toHaveLength(1)
  expect(buttons[0].textContent?.trim()).toBe('Retry')
  return buttons[0]
}

function pressKey(target: HTMLElement, key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event
}

describe('DataMigrationGate', () => {
  it('mounts children immediately when the stored model is current', () => {
    const stored = { value: 1 }
    const migrate = vi.fn(async () => undefined)
    const writeVersion = vi.fn()
    const view = renderGate(stored, [migration(0, migrate)], { writeVersion })

    expect(application(view)).not.toBeNull()
    expect(view.querySelector('[role="dialog"]')).toBeNull()
    expect(migrate).not.toHaveBeenCalled()
    expect(writeVersion).not.toHaveBeenCalled()
  })

  it('automatically advances older data once under StrictMode and waits for the marker write', async () => {
    const stored = { value: 0 }
    const conversion = deferred()
    const markerWrite = deferred()
    const migrate = vi.fn(() => conversion.promise)
    const writeVersion = vi.fn(async (version: number) => {
      await markerWrite.promise
      stored.value = version
    })
    const view = renderGate(stored, [migration(0, migrate)], { writeVersion })

    expect(migrate).toHaveBeenCalledTimes(1)
    expect(application(view)).toBeNull()
    expect(view.querySelector('[role="status"]')?.textContent).toContain('Updating')
    expect(view.querySelector('button')).toBeNull()
    expect(writeVersion).not.toHaveBeenCalled()

    await act(async () => { conversion.resolve() })

    expect(writeVersion.mock.calls).toEqual([[1]])
    expect(application(view)).toBeNull()
    expect(view.querySelector('[role="status"]')).not.toBeNull()

    await act(async () => { markerWrite.resolve() })

    expect(stored.value).toBe(1)
    expect(migrate).toHaveBeenCalledTimes(1)
    expect(application(view)).not.toBeNull()
    expect(view.querySelector('[role="dialog"]')).toBeNull()
  })

  it('keeps children gated after a migration failure and only resumes from the committed marker on retry', async () => {
    const stored = { value: 0 }
    const first = vi.fn(async () => undefined)
    const second = vi.fn()
      .mockRejectedValueOnce(new Error('converter failed'))
      .mockResolvedValue(undefined)
    const view = renderGate(stored, [migration(0, first), migration(1, second)])

    await act(async () => {})
    expect(stored.value).toBe(1)
    expect(application(view)).toBeNull()
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('converter failed')
    expect(second).toHaveBeenCalledTimes(1)

    const retry = retryButton(view)
    await act(async () => {
      retry.click()
      retry.click()
    })

    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(2)
    expect(stored.value).toBe(2)
    expect(application(view)).not.toBeNull()
  })

  it('keeps the step incomplete when the marker write fails', async () => {
    const stored = { value: 0 }
    const migrate = vi.fn(async () => undefined)
    const writeVersion = vi.fn((version: number) => { stored.value = version })
      .mockRejectedValueOnce(new Error('marker quota failure'))
    const view = renderGate(stored, [migration(0, migrate)], { writeVersion })

    await act(async () => {})
    expect(migrate).toHaveBeenCalledTimes(1)
    expect(writeVersion).toHaveBeenCalledTimes(1)
    expect(stored.value).toBe(0)
    expect(application(view)).toBeNull()
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('marker quota failure')

    await act(async () => { retryButton(view).click() })

    expect(migrate).toHaveBeenCalledTimes(2)
    expect(stored.value).toBe(1)
    expect(application(view)).not.toBeNull()
  })

  it.each([1, 4])('handles a marker that has changed to version %i before retry', async version => {
    const stored = { value: 0 }
    const migrate = vi.fn().mockRejectedValue(new Error('converter failed'))
    const writeVersion = vi.fn()
    const view = renderGate(stored, [migration(0, migrate)], { writeVersion })

    await act(async () => {})
    stored.value = version
    await act(async () => { retryButton(view).click() })

    expect(migrate).toHaveBeenCalledTimes(1)
    expect(writeVersion).not.toHaveBeenCalled()
    expect(view.querySelector('button')).toBeNull()
    if (version === 1) {
      expect(application(view)).not.toBeNull()
      expect(view.querySelector('[role="dialog"]')).toBeNull()
    } else {
      expect(application(view)).toBeNull()
      expect(view.querySelector('[role="alert"]')?.textContent).toContain('newer version')
    }
  })

  it('does not mount children or mutate data from a newer version', () => {
    const stored = { value: 4 }
    const migrate = vi.fn(async () => undefined)
    const writeVersion = vi.fn()
    const view = renderGate(stored, [migration(0, migrate)], { writeVersion })
    const dialog = view.querySelector<HTMLElement>('[role="dialog"]')!

    expect(application(view)).toBeNull()
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('newer version')
    expect(view.querySelector('button')).toBeNull()
    expect(migrate).not.toHaveBeenCalled()
    expect(writeVersion).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(dialog)
    pressKey(dialog, 'Escape')
    expect(dialog.isConnected).toBe(true)
  })

  it('offers retry when the initial marker read fails', async () => {
    const stored = { value: 0 }
    let blockRead = true
    const readVersion = () => {
      if (blockRead) throw new Error('storage unavailable')
      return stored.value
    }
    const migrate = vi.fn(async () => undefined)
    const view = renderGate(stored, [migration(0, migrate)], { readVersion })

    expect(application(view)).toBeNull()
    expect(migrate).not.toHaveBeenCalled()
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('storage unavailable')

    blockRead = false
    await act(async () => { retryButton(view).click() })

    expect(migrate).toHaveBeenCalledTimes(1)
    expect(stored.value).toBe(1)
    expect(application(view)).not.toBeNull()
  })

  it('traps keyboard focus and blocks dismissal during advancement and after failure', async () => {
    const conversion = deferred()
    const view = renderGate({ value: 0 }, [migration(0, () => conversion.promise)])
    const dialog = view.querySelector<HTMLElement>('[role="dialog"]')!

    expect(isOverlayOpen()).toBe(true)
    expect(document.activeElement).toBe(dialog)
    pressKey(dialog, 'Escape')
    expect(dialog.isConnected).toBe(true)
    expect(pressKey(dialog, 'Tab').defaultPrevented).toBe(true)

    await act(async () => { conversion.reject(new Error('converter failed')) })

    const retry = retryButton(view)
    expect(isOverlayOpen()).toBe(true)
    expect(document.activeElement).toBe(retry)
    pressKey(retry, 'Escape')
    expect(retry.isConnected).toBe(true)
    expect(pressKey(retry, 'Tab').defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(retry)
  })
})
