import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WordStoreValue } from '@/core/createWordStore'
import { WordListGrid } from './WordListGrid'

const words = { '07': 'sock', '08': 'safe', '09': 'soap', '10': 'dice' }
const store: WordStoreValue = {
  words,
  shipped: words,
  saved: {},
  overrides: {},
  setOverride: vi.fn(),
  resetOverride: vi.fn(),
  resetTrials: vi.fn(),
  persist: vi.fn(),
  resetFactory: vi.fn(),
  importSaved: vi.fn(),
  importEffective: vi.fn(),
}

afterEach(() => vi.unstubAllGlobals())

describe('WordListGrid accuracy indicators', () => {
  it('renders the existing indicators and legend from caller-provided counts', () => {
    const markup = renderToStaticMarkup(
      <WordListGrid store={store} keys={Object.keys(words)} accuracyStats={{
        '07': { correct: 4, wrong: 1 },
        '08': { correct: 1, wrong: 1 },
        '09': { correct: 1, wrong: 2 },
        '10': { correct: 0, wrong: 0 },
      }} />,
    )

    expect(markup).toContain('bg-green-500" title="Strong — 4✓ 1✗"')
    expect(markup).toContain('bg-yellow-500" title="OK — 1✓ 1✗"')
    expect(markup).toContain('bg-red-500" title="Weak — 1✓ 2✗"')
    expect(markup).not.toContain('0✓ 0✗')
    expect(markup).toContain('Coloured dot = training history')
  })

  it('omits indicators and the legend without caller data, even with saved training history', () => {
    const getItem = vi.fn().mockReturnValue(JSON.stringify({ 'enc:07': { correct: 4, wrong: 1 } }))
    vi.stubGlobal('localStorage', { getItem })
    const markup = renderToStaticMarkup(<WordListGrid store={store} keys={Object.keys(words)} />)

    expect(markup).toContain('Edit 07: sock')
    expect(markup).not.toContain('Strong —')
    expect(markup).not.toContain('Coloured dot = training history')
    expect(getItem).not.toHaveBeenCalled()
  })
})
