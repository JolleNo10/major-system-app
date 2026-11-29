import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Overlay } from '@/app/layout/Overlay'
import { PWA_UPDATE_STATUS_LABELS } from '@/app/settings/pwaUpdateStatus'
import { usePwaUpdate } from '@/app/settings/usePwaUpdate'
import { readDataModelVersion, writeDataModelVersion } from './dataModelVersion'
import { APP_DATA_MIGRATIONS } from './migrationRegistry'
import { getCurrentDataModelVersion, runDataMigrations, type AppDataMigration } from './migrationRunner'

type GateState =
  | { status: 'current' | 'checking' | 'newer' }
  | { status: 'error'; message: string }

export interface DataMigrationGateProps {
  children: ReactNode
  /** Injectable seams keep the app-owned migration lifecycle directly testable. */
  migrations?: readonly AppDataMigration[]
  readVersion?: () => number
  writeVersion?: (version: number) => void | Promise<void>
}

const ignoreClose = () => undefined

function stateForVersion(version: number, currentVersion: number): GateState {
  if (version > currentVersion) return { status: 'newer' }
  if (version === currentVersion) return { status: 'current' }
  return { status: 'checking' }
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'An unexpected error occurred.'
}

export function DataMigrationGate({
  children,
  migrations = APP_DATA_MIGRATIONS,
  readVersion = readDataModelVersion,
  writeVersion = writeDataModelVersion,
}: DataMigrationGateProps) {
  const currentVersion = getCurrentDataModelVersion(migrations)
  const [state, setState] = useState<GateState>(() => {
    try {
      return stateForVersion(readVersion(), currentVersion)
    } catch (error) {
      return { status: 'error', message: describeError(error) }
    }
  })
  const attemptStarted = useRef(false)

  useEffect(() => {
    if (state.status !== 'checking' || attemptStarted.current) return
    // Keep the guard set through StrictMode effect replay and until an explicit retry.
    attemptStarted.current = true

    async function advanceCompatibility() {
      try {
        const storedVersion = readVersion()
        const nextState = stateForVersion(storedVersion, currentVersion)
        if (nextState.status === 'checking') {
          await runDataMigrations(storedVersion, migrations, writeVersion)
          setState({ status: 'current' })
        } else {
          setState(nextState)
        }
      } catch (error) {
        setState({ status: 'error', message: describeError(error) })
      }
    }

    void advanceCompatibility()
  }, [state.status, currentVersion, migrations, readVersion, writeVersion])

  function retry() {
    attemptStarted.current = false
    setState({ status: 'checking' })
  }

  if (state.status === 'current') return <>{children}</>

  const newerData = state.status === 'newer'

  // Give each dialog state the overlay's initial focus handling.
  return (
    <Overlay
      key={state.status}
      onClose={ignoreClose}
      dismissible={false}
      ariaLabel="Data compatibility"
      header={<h1 className="text-lg font-semibold text-zinc-100">{newerData ? 'Update Memo to continue' : 'Data compatibility'}</h1>}
      maxWidth="max-w-xl"
    >
      <div className="space-y-5">
        {state.status === 'checking' && (
          <p role="status" className="text-sm text-cyan-200">Updating your saved learning data...</p>
        )}
        {newerData && <NewerDataRecovery />}
        {state.status === 'error' && (
          <>
            <p role="alert" className="text-sm leading-6 text-red-300">
              The data update could not be completed: {state.message}
            </p>
            <button
              type="button"
              onClick={retry}
              className="rounded-lg bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-cyan-500"
            >
              Retry
            </button>
          </>
        )}
      </div>
    </Overlay>
  )
}

function NewerDataRecovery() {
  const { status, busy, updateError, checkForUpdate } = usePwaUpdate('manual-only')

  return (
    <>
      <p role="alert" className="text-sm leading-6 text-zinc-300">
        Your saved learning data belongs to a newer version of Memo. Update Memo to continue.
      </p>
      <p role="status" className="text-sm leading-6 text-violet-300">
        {PWA_UPDATE_STATUS_LABELS[status]}
        {status === 'up-to-date' && '. No update is currently available. Memo still needs a version that supports your saved data.'}
      </p>
      {updateError && <p role="alert" className="text-sm leading-6 text-red-300">{updateError}</p>}
      <button
        type="button"
        onClick={() => { void checkForUpdate() }}
        disabled={busy}
        className="rounded-lg bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-cyan-500 disabled:opacity-50"
      >
        Check for updates
      </button>
    </>
  )
}
