// @vitest-environment jsdom

import { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { createBackupJson, downloadBackupFile, reservePwaDataOperation, releaseReservation } = vi.hoisted(() => ({ createBackupJson: vi.fn(), downloadBackupFile: vi.fn(), reservePwaDataOperation: vi.fn(), releaseReservation: vi.fn() }))
vi.mock('./backup', () => ({ createBackupJson, downloadBackupFile }))
vi.mock('@/app/settings/usePwaUpdate', () => ({ reservePwaDataOperation }))

import { useBackupExport } from './useBackupExport'

let root: Root | null = null
let button: HTMLButtonElement

beforeEach(() => {
  createBackupJson.mockReset()
  downloadBackupFile.mockReset()
  reservePwaDataOperation.mockReset()
  releaseReservation.mockReset()
  reservePwaDataOperation.mockReturnValue(releaseReservation)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

function Harness() {
  const backup = useBackupExport(true)
  const [, render] = useState(0)
  return createElement('div', null,
    createElement('button', { disabled: backup.busy, onClick: () => { void backup.run(); render(n => n + 1) } }, backup.busy ? 'Creating backup?' : 'Download backup'),
    backup.error && createElement('p', { role: 'alert' }, 'Backup failed: ' + backup.error),
  )
}

describe('backup export operation', () => {
  it('exposes backup failures as visible errors', async () => {
    createBackupJson.mockRejectedValue(new Error('Attempt migration did not complete.'))
    const mount = document.createElement('div')
    document.body.append(mount)
    act(() => { root = createRoot(mount); root.render(createElement(Harness)) })
    await act(async () => {
      mount.querySelector('button')!.click()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(mount.querySelector('[role="alert"]')?.textContent).toBe('Backup failed: Attempt migration did not complete.')
    expect(releaseReservation).toHaveBeenCalledOnce()
  })

  it('does not start collection when a PWA update already owns the coordinator', async () => {
    reservePwaDataOperation.mockReturnValue(null)
    const mount = document.createElement('div')
    document.body.append(mount)
    act(() => { root = createRoot(mount); root.render(createElement(Harness)) })

    await act(async () => { mount.querySelector('button')!.click(); await Promise.resolve() })
    expect(createBackupJson).not.toHaveBeenCalled()
    expect(releaseReservation).not.toHaveBeenCalled()
    expect(mount.querySelector('[role="alert"]')?.textContent).toContain('PWA update or restart is in progress')
  })

  it('shares one in-flight operation and resets its busy state after download', async () => {
    let resolveJson!: (json: string) => void
    createBackupJson.mockImplementation(() => new Promise<string>(resolve => { resolveJson = resolve }))
    downloadBackupFile.mockResolvedValue(undefined)
    const mount = document.createElement('div')
    document.body.append(mount)
    act(() => {
      root = createRoot(mount)
      root.render(createElement(Harness))
    })
    button = mount.querySelector('button')!

    await act(async () => {
      button.click()
      button.click()
      await Promise.resolve()
    })
    expect(reservePwaDataOperation).toHaveBeenCalledOnce()
    expect(createBackupJson).toHaveBeenCalledOnce()
    expect(button.disabled).toBe(true)

    await act(async () => {
      resolveJson('{"format":"memo-backup"}')
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(downloadBackupFile).toHaveBeenCalledOnce()
    expect(releaseReservation).toHaveBeenCalledOnce()
    expect(button.disabled).toBe(false)
  })
})
