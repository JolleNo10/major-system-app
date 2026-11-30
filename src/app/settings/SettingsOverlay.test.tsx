// @vitest-environment jsdom

import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { readBackupFile, replaceWithRestoreStartup } = vi.hoisted(() => ({ readBackupFile: vi.fn(), replaceWithRestoreStartup: vi.fn() }))
vi.mock('@/app/backup/restore', () => ({ readBackupFile, replaceWithRestoreStartup }))
import { SettingsProvider } from './SettingsContext'
import { SettingsOverlay } from './SettingsOverlay'
import type { PwaUpdate } from './usePwaUpdate'

let root: Root | null = null
let mount: HTMLDivElement

const backup = { busy: false as boolean, error: null as string | null, run: vi.fn(async () => undefined) }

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
  backup.busy = false
  backup.error = null
  backup.run.mockClear()
  readBackupFile.mockReset()
  replaceWithRestoreStartup.mockReset()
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

    const offlineMode = mount.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Offline mode"]')!
    act(() => getButton('10 pairs').click())
    act(() => offlineMode.click())

    expect(offlineMode.getAttribute('aria-checked')).toBe('true')
    expect(JSON.parse(localStorage.getItem('major-settings')!)).toMatchObject({
      piPairsPerAnswer: 10,
      offlineMode: true,
    })
  })

  it('offers a complete data backup with busy state and visible errors', () => {
    backup.busy = true
    backup.error = 'The database could not be read.'
    renderSettings()

    expect(mount.textContent).toContain('Complete application backup')
    expect(mount.textContent).toContain('canonical and historical Pi story records')
    expect([...mount.querySelectorAll('button')].find(button => button.textContent?.trim().startsWith('Creating backup'))?.disabled).toBe(true)
    expect(mount.querySelector('[role="alert"]')?.textContent).toBe('Backup failed: The database could not be read.')
    backup.busy = false
    backup.error = null
  })

  it('requires Home for backup creation', () => {
    backup.busy = false
    renderSettings({}, false)

    expect(mount.textContent).toContain('Return Home and wait for any app update to finish before creating a backup.')
    expect(getButton('Download backup').disabled).toBe(true)
    expect(getButton('Check for updates').disabled).toBe(false)
  })

  it('blocks backup during PWA work', () => {
    renderSettings({ busy: true }, false)
    expect(getButton('Download backup').disabled).toBe(true)
  })

  it('blocks manual PWA updates during backup', () => {
    backup.busy = true
    renderSettings({}, true)
    expect([...mount.querySelectorAll('button')].find(button => button.textContent?.trim().startsWith('Creating backup'))?.disabled).toBe(true)
    expect(getButton('Check for updates').disabled).toBe(true)
    backup.busy = false
  })

  it('starts a backup from settings', () => {
    backup.run.mockClear()
    renderSettings()
    act(() => getButton('Download backup').click())
    expect(backup.run).toHaveBeenCalledOnce()
  })



  it('uses only the latest file validation and disables selection during restore handoff', async () => {
    const resolvers = new Map<string, (value: { json: string; backup: { createdAt: string } }) => void>()
    readBackupFile.mockImplementation((file: File) => new Promise(resolve => resolvers.set(file.name, resolve)))
    renderSettings()

    chooseRestoreFile('older.json')
    expect(getRestoreFileInput().disabled).toBe(false)
    chooseRestoreFile('newer.json')
    expect(getRestoreFileInput().disabled).toBe(false)
    await act(async () => {
      resolvers.get('newer.json')!({ json: '{"newer":true}', backup: { createdAt: '2026-11-30T12:00:00Z' } })
      await Promise.resolve()
    })
    expect(mount.textContent).toContain(new Date('2026-11-30T12:00:00Z').toLocaleString())

    await act(async () => {
      resolvers.get('older.json')!({ json: '{"older":true}', backup: { createdAt: '2020-01-01T00:00:00Z' } })
      await Promise.resolve()
    })
    expect(mount.textContent).toContain(new Date('2026-11-30T12:00:00Z').toLocaleString())
    expect(mount.textContent).not.toContain(new Date('2020-01-01T00:00:00Z').toLocaleString())

    act(() => mount.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click())
    chooseRestoreFile('latest.json')
    expect(mount.querySelector('input[type="checkbox"]')).toBeNull()
    await act(async () => {
      resolvers.get('latest.json')!({ json: '{"latest":true}', backup: { createdAt: '2025-01-01T00:00:00Z' } })
      await Promise.resolve()
    })
    const confirmation = mount.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(confirmation.checked).toBe(false)
    act(() => confirmation.click())
    act(() => getButton('Restore backup').click())
    expect(replaceWithRestoreStartup).toHaveBeenCalledWith('{"latest":true}')
    expect(getRestoreFileInput().disabled).toBe(true)
  })

  it('supports a manual update check', () => {
    const checkForUpdate = vi.fn(async () => undefined)
    renderSettings({ checkForUpdate })

    act(() => getButton('Check for updates').click())

    expect(checkForUpdate).toHaveBeenCalledOnce()
  })
})

function renderSettings(pwaOverrides: Partial<PwaUpdate> = {}, backupAvailable = true): void {
  mount = document.createElement('div')
  document.body.append(mount)
  act(() => {
    root = createRoot(mount)
    root.render(createElement(SettingsProvider, null,
      createElement(SettingsOverlay, { onClose: vi.fn(), pwa: { ...pwa, ...pwaOverrides }, backup, backupAvailable }),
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


function chooseRestoreFile(name: string): void {
  const input = getRestoreFileInput()
  const file = new File(['{}'], name, { type: 'application/json' })
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  act(() => input.dispatchEvent(new Event('change', { bubbles: true })))
}

function getRestoreFileInput(): HTMLInputElement {
  return mount.querySelector<HTMLInputElement>('input[type="file"]')!
}
