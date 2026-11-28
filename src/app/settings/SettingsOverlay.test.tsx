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
  checking: false,
  needRefresh: false,
  lastChecked: null,
  updateError: null,
  checkForUpdate: vi.fn(async () => undefined),
  updateNow: vi.fn(async () => undefined),
}

describe('Settings app version', () => {
  it('reports an update check failure instead of claiming the app is current', () => {
    renderSettings({ updateError: 'Could not contact the update service.' })

    expect(mount.textContent).toContain('Check failed')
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
  const button = [...mount.querySelectorAll('button')].find(candidate => candidate.textContent?.trim() === label)
  if (!button) throw new Error(`Missing button: ${label}`)
  return button
}
