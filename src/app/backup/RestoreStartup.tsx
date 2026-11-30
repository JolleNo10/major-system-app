import { useEffect, useRef, useState } from 'react'
import { Overlay } from '@/app/layout/Overlay'
import { readBackupFile, readRestoreMarker, restoreBackupJson, type ValidatedBackup } from './restore'

const reloadPage = () => window.location.reload()

interface Props {
  initialJson?: string | null
  reload?: () => void
  reservation?: () => void
}

export function RestoreStartup({ initialJson = null, reload = reloadPage, reservation }: Props) {
  const [json, setJson] = useState<string | null>(initialJson)
  const [backup, setBackup] = useState<Pick<ValidatedBackup, 'createdAt'> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(Boolean(initialJson))
  const [confirmed, setConfirmed] = useState(false)
  const [validating, setValidating] = useState(false)
  const selectionSequence = useRef(0)
  const started = useRef(false)

  useEffect(() => {
    if (!initialJson || started.current) return
    started.current = true
    setBusy(true)
    void restoreBackupJson(initialJson, { reservation, onRestored: reload }).catch(cause => {
      started.current = false
      setJson(null)
      setBackup(null)
      setError(cause instanceof Error ? cause.message : 'Unknown restore error.')
    }).finally(() => setBusy(false))
  }, [initialJson, reload, reservation])

  async function selectFile(file: File | undefined) {
    const sequence = ++selectionSequence.current
    setError(null)
    setBackup(null)
    setJson(null)
    setConfirmed(false)
    setValidating(Boolean(file))
    if (!file) return
    try {
      const { json, backup: validated } = await readBackupFile(file)
      if (sequence === selectionSequence.current) {
        setBackup({ createdAt: validated.createdAt })
        setJson(json)
      }
    } catch (cause) {
      if (sequence === selectionSequence.current) setError(cause instanceof Error ? cause.message : 'Could not read the backup file.')
    } finally {
      if (sequence === selectionSequence.current) setValidating(false)
    }
  }

  async function restore() {
    if (!json || !confirmed || busy) return
    setBusy(true)
    started.current = true
    try {
      if (!readRestoreMarker()) throw new Error('Restore was not marked as in progress. Start again from Settings.')
      await restoreBackupJson(json, { onRestored: reload })
    } catch (cause) {
      started.current = false
      setError(cause instanceof Error ? cause.message : 'Unknown restore error.')
    } finally {
      setBusy(false)
    }
  }

  const date = backup ? new Date(backup.createdAt).toLocaleString() : ''
  return (
    <Overlay
      onClose={() => undefined}
      dismissible={false}
      ariaLabel="Restore backup"
      header={<h1 className="text-lg font-semibold text-zinc-100">Restore your data</h1>}
      maxWidth="max-w-xl"
    >
      <div className="space-y-5">
        <p role="alert" className="text-sm leading-6 text-zinc-300">
          A restore was interrupted or is waiting to finish. Memo is paused so it cannot use partially restored data.
          Choose the backup file again to retry. Close other Memo tabs before continuing.
        </p>
        <label className="block text-sm text-zinc-300">
          Backup file
          <input type="file" accept=".json,application/json" onChange={event => { void selectFile(event.currentTarget.files?.[0]) }} className="mt-2 block w-full text-sm" disabled={busy} />
        </label>
        {validating && <p role="status" className="text-sm text-cyan-200">Checking backup...</p>}
        {backup && <>
          <p className="text-sm text-cyan-200">Backup date: {date}</p>
          <p className="text-sm text-amber-200">Restoring replaces all Memo learning data and settings on this device. It does not merge records.</p>
          <label className="flex items-start gap-3 text-sm text-zinc-300">
            <input type="checkbox" checked={confirmed} disabled={validating || busy} onChange={event => setConfirmed(event.currentTarget.checked)} />
            <span>I understand this replaces my current Memo data.</span>
          </label>
          <button type="button" onClick={() => { void restore() }} disabled={!confirmed || validating || busy}
            className="rounded-lg bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? 'Restoring…' : 'Restore backup'}
          </button>
        </>}
        {busy && !backup && <p role="status" className="text-sm text-cyan-200">Restoring backup…</p>}
        {error && <p role="alert" className="text-sm text-rose-300">Restore failed: {error}</p>}
      </div>
    </Overlay>
  )
}
