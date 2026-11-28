import { describe, expect, it } from 'vitest'
import { deleteStory, exportStories, getStory, getStorySegs, importStories, putStory } from './piStories'

describe('Pi stories without IndexedDB', () => {
  it('keeps interactive reads best-effort', async () => {
    await expect(getStory(0)).resolves.toBeNull()
    await expect(getStorySegs()).resolves.toEqual([])
  })

  it('rejects authored saves and deletes', async () => {
    await expect(putStory(0, { text: 'Remember this', image: null })).rejects.toThrow('IndexedDB is unavailable')
    await expect(deleteStory(0)).rejects.toThrow('IndexedDB is unavailable')
  })

  it('rejects imports that would write a story in either backup format', async () => {
    const legacy = [{ seg: 0, text: 'Remember this', imageDataUrl: null }]
    const versioned = {
      version: 1,
      mnemonics: [{ targetId: 'pi:segment:0', text: 'Remember this', imageDataUrl: null }],
    }

    await expect(importStories(JSON.stringify(legacy))).rejects.toThrow('IndexedDB is unavailable')
    await expect(importStories(JSON.stringify(versioned))).rejects.toThrow('IndexedDB is unavailable')
  })

  it('rejects export when storage is unavailable', async () => {
    await expect(exportStories()).rejects.toThrow('IndexedDB is unavailable')
  })
})
