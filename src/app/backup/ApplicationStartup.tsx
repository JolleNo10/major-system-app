import { useEffect, useState, type ReactNode } from 'react'
import { DataMigrationGate } from '@/app/dataMigrations/DataMigrationGate'
import { readRestoreMarker } from './restore'
import { RestoreStartup } from './RestoreStartup'

export function ApplicationStartup({ children }: { children: ReactNode }) {
  const [restoreJson, setRestoreJson] = useState<string | null>(() => {
    try { return readRestoreMarker() ? '' : null } catch { return '' }
  })
  useEffect(() => {
    const start = (event: Event) => {
      const json = (event as CustomEvent<string>).detail
      setRestoreJson(typeof json === 'string' ? json : '')
    }
    window.addEventListener('memo-restore-start', start)
    return () => window.removeEventListener('memo-restore-start', start)
  }, [])

  if (restoreJson !== null) {
    return <RestoreStartup initialJson={restoreJson || null} />
  }
  return <DataMigrationGate>{children}</DataMigrationGate>
}
