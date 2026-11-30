import { useRef, useState } from 'react'
import { reservePwaDataOperation } from '@/app/settings/usePwaUpdate'
import { createBackupJson, downloadBackupFile } from './backup'

export interface BackupExportState {
  busy: boolean
  error: string | null
  run: () => Promise<void>
}

export function useBackupExport(available: boolean): BackupExportState {
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(): Promise<void> {
    if (running.current) return
    if (!available) {
      setError('Backup is unavailable. Return Home and wait for any app update to finish.')
      return
    }
    const releasePwaReservation = reservePwaDataOperation()
    if (!releasePwaReservation) {
      setError('A PWA update or restart is in progress. Try creating the backup again when it finishes.')
      return
    }
    running.current = true
    setBusy(true)
    setError(null)
    try {
      const json = await createBackupJson()
      await downloadBackupFile(json)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unknown error')
    } finally {
      running.current = false
      releasePwaReservation()
      setBusy(false)
    }
  }

  return { busy, error, run }
}
