// @vitest-environment jsdom

import { act, createElement, StrictMode, useMemo, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { PageLayout } from './PageLayout'
import { PageLayoutProvider, useLayoutHeader, useRails } from './PageLayoutContext'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
})

describe('PageLayout slot registration', () => {
  it('does not recurse when a publisher publishes memoized values', async () => {
    const mount = document.createElement('div')
    document.body.append(mount)
    await act(async () => {
      root = createRoot(mount)
      root.render(createElement(StrictMode, null,
        createElement(PageLayoutProvider, null,
          createElement(PageLayout, null, createElement(UnstableRailPublisher)),
        ),
      ))
      await Promise.resolve()
    })
    expect(mount.textContent).toContain('registered rail')
    expect(mount.textContent).toContain('registered header')
  })

  it('registers and clears header and rails when their publisher unmounts', async () => {
    const mount = document.createElement('div')
    document.body.append(mount)
    await act(async () => {
      root = createRoot(mount)
      root.render(createElement(PageLayoutProvider, null, createElement(PublisherHarness)))
      await Promise.resolve()
    })
    expect(mount.textContent).toContain('registered header')
    expect(mount.textContent).toContain('registered rail')
    await act(async () => {
      mount.querySelector<HTMLButtonElement>('[data-remove-publisher]')?.click()
      await Promise.resolve()
    })
    expect(mount.textContent).not.toContain('registered header')
    expect(mount.textContent).not.toContain('registered rail')
    expect(mount.querySelectorAll('button').length).toBe(1)
  })

  it('opens and closes a rail drawer and dismisses it with Escape', async () => {
    const mount = document.createElement('div')
    document.body.append(mount)
    await act(async () => {
      root = createRoot(mount)
      root.render(createElement(PageLayoutProvider, null,
        createElement(PageLayout, null, createElement(Publisher)),
      ))
      await Promise.resolve()
    })
    await act(async () => { [...mount.querySelectorAll('button')].find(b => b.textContent?.includes('Stats'))?.click() })
    expect(mount.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Stats')
    await act(async () => { mount.querySelector<HTMLButtonElement>('[aria-label="Close"]')?.click() })
    expect(mount.querySelector('[role="dialog"]')).toBeNull()
    await act(async () => { [...mount.querySelectorAll('button')].find(b => b.textContent?.includes('Tools'))?.click() })
    const drawer = mount.querySelector<HTMLElement>('[role="dialog"]')!
    await act(async () => { drawer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(mount.querySelector('[role="dialog"]')).toBeNull()
  })
})

function UnstableRailPublisher() {
  const rails = useMemo(() => ({ left: <span>registered rail</span> }), [])
  const header = useMemo(() => <span>registered header</span>, [])
  useRails(rails)
  useLayoutHeader(header)
  return null
}

function PublisherHarness() {
  const [published, setPublished] = useState(true)
  return createElement('div', null,
    createElement('button', { 'data-remove-publisher': true, onClick: () => setPublished(false) }, 'Remove publisher'),
    published ? createElement(Publisher) : null,
    createElement(PageLayout, null, createElement('span', null, 'center')),
  )
}

function Publisher() {
  const rails = useMemo(() => ({ left: <span>registered rail</span>, leftLabel: 'Stats', right: <span>tools</span>, rightLabel: 'Tools' }), [])
  const header = useMemo(() => <span>registered header</span>, [])
  useRails(rails)
  useLayoutHeader(header)
  return null
}
