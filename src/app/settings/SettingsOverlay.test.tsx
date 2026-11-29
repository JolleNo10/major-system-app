// @vitest-environment jsdom

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider } from './SettingsContext'
import { SettingsOverlay } from './SettingsOverlay'
import type { PwaUpdate } from './usePwaUpdate'

let root: Root | null = null
let mount: HTMLDivElement

const pwa: PwaUpdate = {
  buildTime: '2026-08-16T00:00:00.000Z',
  version: 'test',
  buildCommit: 'test',
  status: 'not-checked',
  restartRequired: false,
  busy: false,
  lastChecked: null,
  updateError: null,
  checkForUpdate: vi.fn(async () => undefined),
}

describe('Settings app version', () => {
  it('shows restart required alongside an update error and offers one check action', () => {
    renderSettings({ status: 'restart-required', restartRequired: true, updateError: 'Activation timed out.' })
    expect(mount.textContent).toContain('Restart required')
    expect(mount.querySelector('[role="alert"]')?.textContent).toBe('Activation timed out.')
    expect(mount.textContent).not.toContain('Up to date')
    expect(getButtons('Check for updates')).toHaveLength(1)
  })

  it('starts unchecked and consolidates update actions into one button', () => {
    renderSettings()
    expect(mount.textContent).toContain('Not checked')
    expect(mount.textContent).not.toContain('Up to date')
    expect(getButtons('Check for updates')).toHaveLength(1)
    expect(getButtons('Update now')).toHaveLength(0)
  })

  it.each([
    ['checking', 'Checking'],
    ['installing', 'Installing update'],
    ['applying', 'Applying update'],
    ['up-to-date', 'Up to date'],
    ['update-ready', 'Update ready'],
  ] as const)('shows the %s lifecycle state', (status, label) => {
    const busy = status === 'checking' || status === 'installing' || status === 'applying'
    renderSettings({ status, busy })
    expect(mount.textContent).toContain(label)
    expect(getButton(busy ? label + '\u2026' : 'Check for updates').disabled).toBe(busy)
  })

  it('reports an update check failure instead of claiming the app is current', () => {
    renderSettings({ status: 'failed', updateError: 'Could not contact the update service.' })

    expect(mount.textContent).toContain('Check/update failed')
    expect(mount.querySelector('[role="alert"]')?.textContent).toBe('Could not contact the update service.')
    expect(mount.textContent).not.toContain('Up to date')
  })
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  localStorage.removeItem('major-settings')
})

describe('Settings controls', () => {
  it('exposes Major System, Pi and offline settings', () => {
    renderSettings()

    const headings = [...mount.querySelectorAll('h3')].map(heading => heading.textContent)
    expect(headings).toEqual(expect.arrayContaining([
      'Mastery speed tolerance',
      'Unmastered focus',
      'Max π digits available',
      'Pairs per answer',
      'Maintenance batch size',
      'Offline mode',
      'App version',
    ]))
    expect(mount.textContent).not.toContain('World Countries')

    const offlineMode = mount.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Offline mode"]')!
    act(() => getButton('10 pairs').click())
    act(() => offlineMode.click())

    expect(offlineMode.getAttribute('aria-checked')).toBe('true')
    expect(JSON.parse(localStorage.getItem('major-settings')!)).toMatchObject({
      piPairsPerAnswer: 10,
      offlineMode: true,
    })
  })

  it('supports a manual update check', () => {
    const checkForUpdate = vi.fn(async () => undefined)
    renderSettings({ checkForUpdate })

    act(() => getButton('Check for updates').click())

    expect(checkForUpdate).toHaveBeenCalledOnce()
  })
})

function renderSettings(pwaOverrides: Partial<PwaUpdate> = {}): void {
  mount = document.createElement('div')
  document.body.append(mount)
  act(() => {
    root = createRoot(mount)
    root.render(createElement(SettingsProvider, null,
      createElement(SettingsOverlay, { onClose: vi.fn(), pwa: { ...pwa, ...pwaOverrides } }),
    ))
  })
}

function getButton(label: string): HTMLButtonElement {
  const [button] = getButtons(label)
  if (!button) throw new Error(`Missing button: ${label}`)
  return button
}

function getButtons(label: string): HTMLButtonElement[] {
  return [...mount.querySelectorAll('button')].filter(button => button.textContent?.trim() === label)
}
