import { createContext, useContext, useState, useCallback, useRef, type ReactNode } from 'react'
import { loadSettings, saveSettings, type Settings } from '@/app/settings/settings'

interface SettingsContextValue {
  settings: Settings
  update: (patch: Partial<Settings>) => void
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const latestSettings = useRef(settings)

  const update = useCallback((patch: Partial<Settings>) => {
    const next = { ...latestSettings.current, ...patch }
    latestSettings.current = next
    setSettings(next)
    saveSettings(next)
  }, [])

  return (
    <SettingsContext.Provider value={{ settings, update }}>
      {children}
    </SettingsContext.Provider>
  )
}

export function useSettings() {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider')
  return ctx
}
