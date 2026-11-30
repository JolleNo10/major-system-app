// @vitest-environment jsdom

import { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { createBackupJson, downloadBackupFile } = vi.hoisted(() => ({ createBackupJson: vi.fn(), downloadBackupFile: vi.fn() }))
vi.mock('./backup', () => ({ createBackupJson, downloadBackupFile }))

import { useBackupExport } from './useBackupExport'

let root: Root | null = null
let button: HTMLButtonElement

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  createBackupJson.mockReset()
  downloadBackupFile.mockReset()
})

function Harness() {
  const backup = useBackupExport()
  const [, render] = useState(0)
  return createElement('button', { disabled: backup.busy, onClick: () => { void backup.run(); render(n => n + 1) } }, backup.busy ? 'Creating backup…' : 'Download backup')
}

describe('backup export operation', () => {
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
    expect(createBackupJson).toHaveBeenCalledOnce()
    expect(button.disabled).toBe(true)

    await act(async () => {
      resolveJson('{"format":"memo-backup"}')
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(downloadBackupFile).toHaveBeenCalledOnce()
    expect(button.disabled).toBe(false)
  })
})
