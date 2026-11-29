// @vitest-environment jsdom

import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsProvider, useSettings } from './SettingsContext'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  localStorage.removeItem('major-settings')
  vi.restoreAllMocks()
})

describe('SettingsProvider updates', () => {
  it('does not write on mount and merges consecutive updates with one persistence write each', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    localStorage.setItem('major-settings', JSON.stringify({ worldCountriesFuzzyAnswerMatching: false }))
    setItem.mockClear()
    const mount = document.createElement('div')
    document.body.append(mount)
    act(() => {
      root = createRoot(mount)
      root.render(createElement(StrictMode, null,
        createElement(SettingsProvider, null, createElement(Updater)),
      ))
    })
    expect(setItem).not.toHaveBeenCalled()
    act(() => mount.querySelector<HTMLButtonElement>('button')?.click())
    expect(mount.textContent).toContain('2.1:true')
    expect(setItem).toHaveBeenCalledTimes(2)
    setItem.mockClear()
    act(() => mount.querySelector<HTMLButtonElement>('[data-action="single"]')?.click())
    expect(setItem).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem('major-settings')!)).toMatchObject({
      masteryLatencyFactor: 1.9,
      offlineMode: true,
      worldCountriesFuzzyAnswerMatching: false,
    })
  })
})

function Updater() {
  const { settings, update } = useSettings()
  return createElement('div', null,
    createElement('span', null, `${settings.masteryLatencyFactor}:${settings.offlineMode}`),
    createElement('button', { onClick: () => {
      update({ masteryLatencyFactor: 2.1 })
      update({ offlineMode: true })
    } }, 'Update'),
    createElement('button', { 'data-action': 'single', onClick: () => update({ masteryLatencyFactor: 1.9 }) }, 'Single update'),
  )
}
