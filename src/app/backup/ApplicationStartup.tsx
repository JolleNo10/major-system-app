import { useEffect, useState, type ReactNode } from 'react'
import { DataMigrationGate } from '@/app/dataMigrations/DataMigrationGate'
import { readRestoreMarker, type RestoreHandoff } from './restore'
import { RestoreStartup } from './RestoreStartup'

type RestoreRequest = { json: string | null; releaseReservation?: () => void }

export function ApplicationStartup({ children }: { children: ReactNode }) {
  const [restoreRequest, setRestoreRequest] = useState<RestoreRequest | null>(() => {
    try { return readRestoreMarker() ? { json: null } : null } catch { return { json: null } }
  })
  useEffect(() => {
    const start = (event: Event) => {
      const handoff = (event as CustomEvent<RestoreHandoff>).detail
      setRestoreRequest({ json: handoff.json, releaseReservation: handoff.releaseReservation })
    }
    window.addEventListener('memo-restore-start', start)
    return () => window.removeEventListener('memo-restore-start', start)
  }, [])

  if (restoreRequest) {
    return <RestoreStartup initialJson={restoreRequest.json} reservation={restoreRequest.releaseReservation} />
  }
  return <DataMigrationGate>{children}</DataMigrationGate>
}
