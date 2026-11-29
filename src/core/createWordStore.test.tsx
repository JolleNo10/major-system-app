// @vitest-environment jsdom

import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWordStore } from './createWordStore'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const shipped = { a: 'ship', b: 'bee', c: 'see' }
const store = createWordStore(shipped, 'test-saved', 'test-overrides')
const otherStore = createWordStore({ a: 'other' }, 'other-saved', 'other-overrides')
let root: Root | null = null
let secondaryRoot: Root | null = null

afterEach(() => {
  act(() => { root?.unmount(); secondaryRoot?.unmount() })
  root = null
  secondaryRoot = null
  document.body.replaceChildren()
  for (const key of ['test-saved', 'test-overrides', 'other-saved', 'other-overrides']) localStorage.removeItem(key)
  vi.restoreAllMocks()
})

function render(strict = false) {
  const mount = document.createElement('div')
  document.body.append(mount)
  act(() => {
    root = createRoot(mount)
    const panel = createElement(store.Provider, null, createElement(Panel))
    root.render(strict ? createElement(StrictMode, null, panel) : panel)
  })
  return mount
}

function Panel() {
  const value = store.useStore()
  return createElement('div', null,
    createElement('output', null, JSON.stringify({ words: value.words, saved: value.saved, overrides: value.overrides })),
    ...[
      ['batch', () => { value.setOverride('a', 'trial'); value.setOverride('b', 'trial-bee') }],
      ['single', () => value.setOverride('a', 'trial')],
      ['remove-a', () => value.resetOverride('a')],
      ['persist', value.persist], ['shipped', () => value.setOverride('a', 'ship')],
      ['trials', value.resetTrials], ['factory', value.resetFactory],
      ['import', () => value.importEffective({ a: 'ship', c: 'custom-see' })],
    ].map(([name, fn]) => createElement('button', { key: name as string, 'data-action': name, onClick: fn as () => void }, name as string)),
  )
}

function click(mount: HTMLElement, action: string) {
  act(() => mount.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)?.click())
}
function state(mount: HTMLElement) {
  return JSON.parse(mount.querySelector('output')!.textContent!) as { words: Record<string,string>; saved: Record<string,string>; overrides: Record<string,string> }
}

describe('createWordStore layered records', () => {
  it('uses shipped, saved and trial precedence and composes consecutive updates', () => {
    localStorage.setItem('test-saved', JSON.stringify({ a: 'saved-a', b: 'saved-b' }))
    localStorage.setItem('test-overrides', JSON.stringify({ a: 'trial-a' }))
    const mount = render()
    expect(state(mount).words).toEqual({ a: 'trial-a', b: 'saved-b', c: 'see' })
    click(mount, 'batch')
    expect(state(mount)).toMatchObject({ words: { a: 'trial', b: 'trial-bee', c: 'see' }, saved: { a: 'saved-a', b: 'saved-b' } })
  })

  it('folds trials into saved, removes shipped restorations and clears trial layers', () => {
    const mount = render()
    click(mount, 'batch')
    click(mount, 'persist')
    expect(state(mount)).toMatchObject({ saved: { a: 'trial', b: 'trial-bee' }, overrides: {} })
    expect(localStorage.getItem('test-overrides')).toBeNull()
    click(mount, 'shipped')
    click(mount, 'persist')
    expect(state(mount).saved).not.toHaveProperty('a')
    click(mount, 'batch')
    click(mount, 'trials')
    expect(state(mount).overrides).toEqual({})
    expect(state(mount).saved).toEqual({ a: 'trial', b: 'trial-bee' })
  })

  it('imports keys while preserving unrelated saved entries and trial overrides', () => {
    localStorage.setItem('test-saved', JSON.stringify({ a: 'old-a', b: 'keep-b' }))
    localStorage.setItem('test-overrides', JSON.stringify({ b: 'trial-b', c: 'old-c' }))
    const mount = render()
    click(mount, 'import')
    expect(state(mount)).toMatchObject({
      words: { a: 'ship', b: 'trial-b', c: 'custom-see' },
      saved: { b: 'keep-b', c: 'custom-see' },
      overrides: { b: 'trial-b' },
    })
  })

  it('removes empty layer keys and resets only this store', () => {
    localStorage.setItem('test-saved', JSON.stringify({ a: 'custom' }))
    localStorage.setItem('test-overrides', JSON.stringify({ a: 'trial' }))
    localStorage.setItem('other-saved', JSON.stringify({ a: 'separate' }))
    const mount = render()
    expect(state(mount).words.a).toBe('trial')
    click(mount, 'factory')
    expect(state(mount).words).toEqual(shipped)
    expect(localStorage.getItem('test-saved')).toBeNull()
    expect(localStorage.getItem('test-overrides')).toBeNull()
    expect(localStorage.getItem('other-saved')).toBe('{"a":"separate"}')
    const otherMount = document.createElement('div')
    document.body.append(otherMount)
    act(() => { secondaryRoot = createRoot(otherMount); secondaryRoot.render(createElement(otherStore.Provider, null, createElement(OtherPanel))) })
    expect(otherMount.textContent).toContain('separate')
  })

  it('does not repeat persistence when StrictMode runs the provider', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const mount = render(true)
    setItem.mockClear()
    click(mount, 'single')
    expect(setItem).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem('test-overrides')!)).toEqual({ a: 'trial' })
  })
})

function OtherPanel() {
  const value = otherStore.useStore()
  return createElement('span', null, value.words.a)
}
