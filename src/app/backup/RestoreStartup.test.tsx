// @vitest-environment jsdom

﻿import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { readBackupFile, readRestoreMarker, restoreBackupJson } = vi.hoisted(() => ({
  readBackupFile: vi.fn(),
  readRestoreMarker: vi.fn(),
  restoreBackupJson: vi.fn(),
}))
vi.mock('./restore', () => ({ readBackupFile, readRestoreMarker, restoreBackupJson }))

import { RestoreStartup } from './RestoreStartup'

let root: Root | null = null
let mount: HTMLDivElement

beforeEach(() => {
  readBackupFile.mockReset()
  readRestoreMarker.mockReset().mockReturnValue(true)
  restoreBackupJson.mockReset()
  mount = document.createElement('div')
  document.body.append(mount)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

function render(reload = vi.fn()) {
  act(() => {
    root = createRoot(mount)
    root.render(createElement(RestoreStartup, { reload }))
  })
  return reload
}

function chooseFile(name: string): void {
  const input = mount.querySelector<HTMLInputElement>('input[type="file"]')!
  const file = new File(['{}'], name, { type: 'application/json' })
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  act(() => input.dispatchEvent(new Event('change', { bubbles: true })))
}

describe('restore startup file selection', () => {
  it('keeps only the latest preview, resets confirmation on change, and locks selection during restore', async () => {
    const resolvers = new Map<string, (value: { json: string; backup: { createdAt: string } }) => void>()
    readBackupFile.mockImplementation((file: File) => new Promise(resolve => resolvers.set(file.name, resolve)))
    const reload = render()

    chooseFile('older.json')
    expect(mount.querySelector('[role="status"]')?.textContent).toBe('Checking backup...')
    chooseFile('newer.json')
    expect(mount.querySelector<HTMLInputElement>('input[type="file"]')!.disabled).toBe(false)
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
    chooseFile('latest.json')
    expect(mount.querySelector('input[type="checkbox"]')).toBeNull()
    await act(async () => {
      resolvers.get('latest.json')!({ json: '{"latest":true}', backup: { createdAt: '2025-01-01T00:00:00Z' } })
      await Promise.resolve()
    })
    const confirmation = mount.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(confirmation.checked).toBe(false)
    act(() => confirmation.click())

    let finishRestore!: () => void
    restoreBackupJson.mockImplementation((_json: string, options: { onRestored?: () => void }) => new Promise<void>(resolve => {
      finishRestore = () => { options.onRestored?.(); resolve() }
    }))
    await act(async () => {
      mount.querySelector('button')!.click()
      await Promise.resolve()
    })
    const fileInput = mount.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(fileInput.disabled).toBe(true)
    expect(mount.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(true)
    await act(async () => { finishRestore(); await Promise.resolve() })
    expect(reload).toHaveBeenCalledOnce()
  })
})
