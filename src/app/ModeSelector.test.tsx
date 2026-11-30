// @vitest-environment jsdom

import { act, createElement, useState, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ModeSelector, type HomeSection } from './ModeSelector'
import type { Mode } from '@/app/modes'
import App from './App'
import { SettingsProvider } from './settings/SettingsContext'
import { PageLayoutProvider } from './layout/PageLayoutContext'
import { CardWordsProvider } from '@/features/cards'

const backupState = vi.hoisted(() => ({ busy: false, error: null as string | null, run: vi.fn(async () => undefined) }))

vi.mock('@/app/backup/useBackupExport', () => ({ useBackupExport: () => backupState }))

vi.mock('@/app/settings/usePwaUpdate', () => ({
  usePwaUpdate: () => ({ status: 'not-checked', busy: false }),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  backupState.busy = false
  backupState.error = null
  backupState.run.mockClear()
})

function mount(element: ReactElement) {
  const container = document.createElement('div')
  document.body.append(container)
  act(() => {
    root = createRoot(container)
    root.render(element)
  })
  return container
}

function findButton(label: string) {
  const button = [...document.querySelectorAll('button')]
    .find(candidate => candidate.textContent?.includes(label))
  expect(button).toBeDefined()
  return button as HTMLButtonElement
}

function SelectorHarness({ onSelectMode }: { onSelectMode: (mode: Mode) => void }) {
  const [section, setSection] = useState<HomeSection>(null)
  return createElement(ModeSelector, {
    onSelectMode,
    section,
    onSectionChange: setSection,
  })
}

function AppHarness() {
  return createElement(SettingsProvider, null,
    createElement(CardWordsProvider, null,
      createElement(PageLayoutProvider, null,
        createElement(App),
      ),
    ),
  )
}

describe('ModeSelector application grouping', () => {
  it('keeps backup controls out of Home and blocks drill entry during export', () => {
    backupState.busy = true
    const container = mount(createElement(AppHarness))
    expect(container.textContent).not.toContain('Download backup')
    act(() => findButton('Pi').click())
    expect(document.querySelector('[aria-label="Back"]')).toBeNull()
    expect(container.querySelector('main')?.hasAttribute('inert')).toBe(true)
  })

  it('keeps Pi accessible from the front page', () => {
    const onSelectMode = vi.fn()
    mount(createElement(SelectorHarness, { onSelectMode }))

    expect(document.body.textContent).toContain('Memo · Recite · Maintain · Anchors')
    act(() => findButton('Pi').click())
    expect(onSelectMode).toHaveBeenCalledWith('pi-digits')
  })

  it('preserves Systems and the Major System submenu back path', () => {
    mount(createElement(SelectorHarness, { onSelectMode: vi.fn() }))
    expect(document.body.textContent).toContain('Systems')
    expect(document.body.textContent).toContain('Applications')
    act(() => findButton('Major System').click())
    expect(document.body.textContent).toContain('← Systems')
    expect(document.body.textContent).toContain('Encoding')
    act(() => findButton('Systems').click())
    expect(document.body.textContent).toContain('Major System')
    expect(document.body.textContent).toContain('Deck of Cards')
  })

  it('shows a Deck of Cards hub instead of its child decks on the front page', () => {
    mount(createElement(SelectorHarness, { onSelectMode: vi.fn() }))

    expect(document.body.textContent).toContain('Deck of Cards')
    expect(document.body.textContent).not.toContain('Themed Deck')
    expect(document.body.textContent).not.toContain('PAO Deck')

    act(() => findButton('Deck of Cards').click())

    expect(document.body.textContent).toContain('Themed Deck')
    expect(document.body.textContent).toContain('PAO Deck')
    expect(document.body.textContent).not.toContain('Choose a card mnemonic system')
  })

  it('returns from the card submenu to Applications', () => {
    mount(createElement(SelectorHarness, { onSelectMode: vi.fn() }))

    act(() => findButton('Deck of Cards').click())
    act(() => findButton('Applications').click())

    expect(document.body.textContent).toContain('Deck of Cards')
    expect(document.body.textContent).not.toContain('Themed Deck')
    expect(document.body.textContent).not.toContain('PAO Deck')
  })

  it('keeps the active drill mounted when Escape is pressed', async () => {
    mount(createElement(AppHarness))

    act(() => findButton('Deck of Cards').click())
    act(() => findButton('Themed Deck').click())
    expect(document.querySelector('[aria-label="Back"]')).not.toBeNull()

    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Back"]')?.click())
    expect(document.body.textContent).toContain('← Applications')
    expect(document.body.textContent).toContain('PAO Deck')

    act(() => findButton('Themed Deck').click())
    const backButton = document.querySelector<HTMLButtonElement>('[aria-label="Back"]')
    expect(backButton?.title).toBe('Back')
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await Promise.resolve()
    })
    expect(document.querySelector('[aria-label="Back"]')).toBe(backButton)
  })

  it('selects the existing Themed and PAO mode IDs from the submenu', () => {
    const onSelectMode = vi.fn()
    mount(createElement(SelectorHarness, { onSelectMode }))

    act(() => findButton('Deck of Cards').click())
    act(() => findButton('Themed Deck').click())
    expect(onSelectMode).toHaveBeenLastCalledWith('themed-cards')

    act(() => findButton('PAO Deck').click())
    expect(onSelectMode).toHaveBeenLastCalledWith('pao-cards')
  })
})
