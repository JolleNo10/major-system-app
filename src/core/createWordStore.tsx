import { createContext, useContext, useState, useCallback, useRef, type ReactNode } from 'react'
import type { WordRow } from '@/core/wordsCsv'
import { safeSet, safeRemove } from '@/core/storage'

// Generic 3-layer word store, each layer overriding the one above:
//   shipped (factory defaults) → saved (localStorage) → trial overrides (localStorage)
export type Words = Record<string, string>

export interface WordStoreValue {
  words: Words
  shipped: Words
  saved: Words
  overrides: Words
  setOverride: (key: string, value: string) => void
  resetOverride: (key: string) => void
  resetTrials: () => void
  persist: () => void
  resetFactory: () => void
  importSaved: (rows: WordRow[]) => void
  importEffective: (map: Words) => void
}

interface Snapshot { saved: Words; overrides: Words }

function load(key: string): Words {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

function persistMap(key: string, map: Words) {
  if (Object.keys(map).length) safeSet(key, JSON.stringify(map))
  else safeRemove(key)
}

export function createWordStore(shipped: Words, savedKey: string, overridesKey: string) {
  const Ctx = createContext<WordStoreValue | null>(null)

  function Provider({ children }: { children: ReactNode }) {
    const [snapshot, setSnapshot] = useState<Snapshot>(() => ({
      saved: load(savedKey),
      overrides: load(overridesKey),
    }))
    const latest = useRef(snapshot)

    // All operations derive one authoritative immutable snapshot. The ref is
    // advanced synchronously so sequential updates in one React batch compose.
    const commit = useCallback((next: Snapshot) => {
      latest.current = next
      setSnapshot(next)
    }, [])

    const setOverride = useCallback((key: string, value: string) => {
      const current = latest.current
      const next = { ...current, overrides: { ...current.overrides, [key]: value } }
      commit(next)
      persistMap(overridesKey, next.overrides)
    }, [commit])

    const resetOverride = useCallback((key: string) => {
      const current = latest.current
      const overrides = { ...current.overrides }
      delete overrides[key]
      const next = { ...current, overrides }
      commit(next)
      persistMap(overridesKey, overrides)
    }, [commit])

    const resetTrials = useCallback(() => {
      const next = { ...latest.current, overrides: {} }
      commit(next)
      persistMap(overridesKey, next.overrides)
    }, [commit])

    const persist = useCallback(() => {
      const current = latest.current
      const saved = { ...current.saved }
      for (const [key, value] of Object.entries(current.overrides)) {
        if (value === shipped[key]) delete saved[key]
        else saved[key] = value
      }
      const next = { saved, overrides: {} }
      commit(next)
      persistMap(savedKey, saved)
      persistMap(overridesKey, next.overrides)
    }, [commit])

    const resetFactory = useCallback(() => {
      const next = { saved: {}, overrides: {} }
      commit(next)
      persistMap(savedKey, next.saved)
      persistMap(overridesKey, next.overrides)
    }, [commit])

    const importEffective = useCallback((map: Words) => {
      const current = latest.current
      const saved = { ...current.saved }
      const overrides = { ...current.overrides }
      for (const [key, value] of Object.entries(map)) {
        if (value === shipped[key]) delete saved[key]
        else saved[key] = value
        delete overrides[key]
      }
      const next = { saved, overrides }
      commit(next)
      persistMap(savedKey, saved)
      persistMap(overridesKey, overrides)
    }, [commit])

    const importSaved = useCallback((rows: WordRow[]) => {
      importEffective(Object.fromEntries(rows.map(row => [row.number, row.custom || row.def])))
    }, [importEffective])

    const words = { ...shipped, ...snapshot.saved, ...snapshot.overrides }

    return (
      <Ctx.Provider value={{
        words, shipped, saved: snapshot.saved, overrides: snapshot.overrides,
        setOverride, resetOverride, resetTrials, persist, resetFactory, importSaved, importEffective,
      }}>
        {children}
      </Ctx.Provider>
    )
  }

  function useStore(): WordStoreValue {
    const ctx = useContext(Ctx)
    if (!ctx) throw new Error('word store hook used outside its provider')
    return ctx
  }

  return { Provider, useStore }
}
