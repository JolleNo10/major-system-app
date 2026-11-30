import { useRef, useState, type ReactNode } from 'react'
import { useSettings } from '@/app/settings/SettingsContext'
import {
  MASTERY_FACTOR_MIN, MASTERY_FACTOR_MAX, MASTERY_FACTOR_STEP, DEFAULT_SETTINGS,
  MAINTAIN_BATCH_MIN, MAINTAIN_BATCH_MAX, MAINTAIN_BATCH_STEP,
  UNMASTERED_SHARE_MIN, UNMASTERED_SHARE_MAX, UNMASTERED_SHARE_STEP,
} from '@/app/settings/settings'
import { masteryFastMs, RECALL_SLOW_MS } from '@/core/scoring/scoring'
import { Overlay } from '@/app/layout/Overlay'
import { DIGITS_PER_SEGMENT, PI_DIGIT_COUNT } from '@/features/pi'
import { Switch } from '@/core/ui/Switch'
import { PWA_UPDATE_STATUS_LABELS } from './pwaUpdateStatus'
import type { PwaUpdate } from '@/app/settings/usePwaUpdate'
import type { BackupExportState } from '@/app/backup/useBackupExport'
import { readBackupFile, replaceWithRestoreStartup } from '@/app/backup/restore'

interface Props {
  onClose: () => void
  pwa: PwaUpdate
  backup: BackupExportState
  backupAvailable: boolean
}

export function SettingsOverlay({ onClose, pwa, backup, backupAvailable }: Props) {
  const { settings, update } = useSettings()

  const factor = settings.masteryLatencyFactor
  const share = settings.sessionUnmasteredShare
  const maxPiDigits = Math.min(PI_DIGIT_COUNT, 10000)
  const limitS = (masteryFastMs(factor) / 1000).toFixed(1)
  const slowS = (RECALL_SLOW_MS / 1000).toFixed(1)
  const atSlow = masteryFastMs(factor) >= RECALL_SLOW_MS

  const buildLabel = (() => {
    const d = new Date(pwa.buildTime)
    return isNaN(d.getTime()) ? pwa.buildTime : d.toLocaleString()
  })()
  const updateStatus = PWA_UPDATE_STATUS_LABELS[pwa.status]

  return (
    <Overlay
      onClose={onClose}
      ariaLabel="Settings"
      header={<h2 className="font-bold text-zinc-100 text-lg">⚙️ Settings</h2>}
      maxWidth="max-w-xl"
      bodyClassName="space-y-10"
    >

          <SettingsGroup label="Major System">
          <section>
            <div className="flex items-baseline justify-between mb-1">
              <h3 className="font-semibold text-zinc-100">Mastery speed tolerance</h3>
              <span className="text-sm font-mono tabular-nums text-violet-300">≤ {limitS}s</span>
            </div>
            <p className="text-sm text-zinc-500 mb-4">
              How fast a recall must be to count toward mastering a number this round. Mastery
              advances a level only on a correct answer within this limit (recall time, typing
              already discounted) that's also spaced out from the previous one. Higher = slower
              answers still count.
            </p>

            <input
              type="range"
              min={MASTERY_FACTOR_MIN}
              max={MASTERY_FACTOR_MAX}
              step={MASTERY_FACTOR_STEP}
              value={factor}
              onChange={e => update({ masteryLatencyFactor: parseFloat(e.target.value) })}
              className="w-full h-2 accent-violet-600 cursor-pointer touch-none"
            />
            <div className="flex justify-between text-xs text-zinc-600 mt-1">
              <span>Strict (fast only)</span>
              <span>Lenient</span>
            </div>

            <p className="text-xs text-zinc-600 mt-3">
              Reference: fast ≤ 1.2s · slow ≥ {slowS}s.{' '}
              {atSlow
                ? 'At this setting, any answer that isn’t slow counts.'
                : `Answers between ${limitS}s and ${slowS}s won’t count yet.`}
            </p>

            {factor !== DEFAULT_SETTINGS.masteryLatencyFactor && (
              <button
                onClick={() => update({ masteryLatencyFactor: DEFAULT_SETTINGS.masteryLatencyFactor })}
                className="mt-4 px-3 min-h-[36px] rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 text-sm font-medium transition-colors"
              >
                Reset to default
              </button>
            )}
          </section>

          <section>
            <div className="flex items-baseline justify-between mb-1">
              <h3 className="font-semibold text-zinc-100">Unmastered focus</h3>
              <span className="text-sm font-mono tabular-nums text-violet-300">{Math.round(share * 100)}%</span>
            </div>
            <p className="text-sm text-zinc-500 mb-4">
              How much extra the scheduler favours items you haven’t mastered yet this session over
              already-mastered ones. Balanced is the tuned default; higher sharpens the focus on
              weak items, lower spreads exposure more evenly. Spacing between repeats always applies.
              Affects every drill with a “mastered this session” bar (Major System, Cards, PAO).
            </p>
            <input
              type="range"
              min={UNMASTERED_SHARE_MIN}
              max={UNMASTERED_SHARE_MAX}
              step={UNMASTERED_SHARE_STEP}
              value={share}
              onChange={e => update({ sessionUnmasteredShare: parseFloat(e.target.value) })}
              className="w-full h-2 accent-violet-600 cursor-pointer touch-none"
            />
            <div className="flex justify-between text-xs text-zinc-600 mt-1">
              <span>Even exposure</span>
              <span>Balanced</span>
              <span>Focus weak</span>
            </div>

            {share !== DEFAULT_SETTINGS.sessionUnmasteredShare && (
              <button
                onClick={() => update({ sessionUnmasteredShare: DEFAULT_SETTINGS.sessionUnmasteredShare })}
                className="mt-4 px-3 min-h-[36px] rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 text-sm font-medium transition-colors"
              >
                Reset to default
              </button>
            )}
          </section>
          </SettingsGroup>

          <SettingsGroup label="Pi">
          <section>
            <div className="flex items-baseline justify-between mb-1">
              <h3 className="font-semibold text-zinc-100">Max π digits available</h3>
              <span className="text-sm font-mono tabular-nums text-cyan-300">{settings.maxPiDigits}</span>
            </div>
            <p className="text-sm text-zinc-500 mb-4">
              Upper bound for the segment slider in the Pi drill. Raise this as more pi digit data is added.
            </p>
            <input
              type="range"
              min={DIGITS_PER_SEGMENT}
              max={maxPiDigits}
              step={DIGITS_PER_SEGMENT}
              value={settings.maxPiDigits}
              onChange={e => update({ maxPiDigits: +e.target.value })}
              className="w-full h-2 accent-cyan-600 cursor-pointer touch-none"
            />
            <div className="flex justify-between text-xs text-zinc-600 mt-1">
              <span>{DIGITS_PER_SEGMENT}</span>
              <span>{maxPiDigits}</span>
            </div>
          </section>

          <section>
            <div className="flex items-baseline justify-between mb-1">
              <h3 className="font-semibold text-zinc-100">Pairs per answer</h3>
              <span className="text-sm font-mono tabular-nums text-cyan-300">{settings.piPairsPerAnswer}</span>
            </div>
            <p className="text-sm text-zinc-500 mb-3">
              In the Pi drills' typing mode, answer one pair at a time or a whole 10-pair row at once. Ignored in multiple-choice.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {([1, 10] as const).map(size => (
                <button
                  key={size}
                  onClick={() => update({ piPairsPerAnswer: size })}
                  className={`px-4 py-3 rounded-lg border text-sm font-semibold transition-colors ${
                    settings.piPairsPerAnswer === size
                      ? 'bg-cyan-600/20 border-cyan-500 text-zinc-100'
                      : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-500'
                  }`}
                >
                  {size === 1 ? '1 pair' : '10 pairs'}
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="flex items-baseline justify-between mb-1">
              <h3 className="font-semibold text-zinc-100">Maintenance batch size</h3>
              <span className="text-sm font-mono tabular-nums text-cyan-300">
                {settings.piMaintainBatchSegs} seg · {settings.piMaintainBatchSegs * DIGITS_PER_SEGMENT} digits
              </span>
            </div>
            <p className="text-sm text-zinc-500 mb-4">
              Max segments per review batch in the Maintain tab. Larger batches recite longer
              contiguous runs at once (each segment = 20 digits).
            </p>
            <input
              type="range"
              min={MAINTAIN_BATCH_MIN}
              max={MAINTAIN_BATCH_MAX}
              step={MAINTAIN_BATCH_STEP}
              value={settings.piMaintainBatchSegs}
              onChange={e => update({ piMaintainBatchSegs: +e.target.value })}
              className="w-full h-2 accent-cyan-600 cursor-pointer touch-none"
            />
            <div className="flex justify-between text-xs text-zinc-600 mt-1">
              <span>{MAINTAIN_BATCH_MIN}</span>
              <span>{MAINTAIN_BATCH_MAX}</span>
            </div>
          </section>
          </SettingsGroup>

          <SettingsGroup label="Your data">
            <section>
              <h3 className="font-semibold text-zinc-100 mb-1">Complete application backup</h3>
              <p className="text-sm text-zinc-500 mb-4">
                {backupAvailable
                  ? 'Includes every Memo localStorage entry beginning with major-, all practice attempts, and canonical and historical Pi story records with images.'
                  : 'Return Home and wait for any app update to finish before creating a backup.'}
              </p>
              <button
                onClick={() => { void backup.run() }}
                disabled={backup.busy || !backupAvailable}
                className="px-3 min-h-[36px] rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-zinc-100 hover:border-zinc-500 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {backup.busy ? 'Creating backup…' : 'Download backup'}
              </button>
              {backup.error && <p role="alert" className="text-sm text-rose-400 mt-3">Backup failed: {backup.error}</p>}
            </section>
            <RestoreBackupControl available={backupAvailable} backup={backup} />
          </SettingsGroup>
          <SettingsGroup label="App">
          <section>
            <div className="flex items-center justify-between gap-4 mb-1">
              <h3 className="font-semibold text-zinc-100">Offline mode</h3>
              <Switch
                checked={settings.offlineMode}
                onChange={v => update({ offlineMode: v })}
                label="Offline mode"
              />
            </div>
            <p className="text-sm text-zinc-500">
              When on, the app disables its automatic update checks and continues serving its cached version.
              The browser may still contact the server independently. You can also check manually below.
            </p>
          </section>

          <section>
            <div className="flex items-baseline justify-between mb-1">
              <h3 className="font-semibold text-zinc-100">App version</h3>
              <span className="text-sm font-mono tabular-nums text-violet-300">{updateStatus}</span>
            </div>
            <p className="text-sm text-zinc-500 mb-1">
              Version {pwa.version} · {pwa.buildCommit}
            </p>
            <p className="text-xs text-zinc-600 mb-4">
              Built {buildLabel}
              {pwa.lastChecked != null && ` · Last checked ${new Date(pwa.lastChecked).toLocaleTimeString()}`}
            </p>
            {pwa.updateError && (
              <p role="alert" className="text-sm text-rose-400 mb-3">{pwa.updateError}</p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => { if (!backup.busy) void pwa.checkForUpdate() }}
                disabled={pwa.busy || backup.busy}
                className="px-3 min-h-[36px] rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-zinc-100 hover:border-zinc-500 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pwa.busy ? updateStatus : 'Check for updates'}
              </button>
            </div>
          </section>
          </SettingsGroup>
    </Overlay>
  )
}

function SettingsGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-3 mb-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">{label}</h2>
        <div className="flex-1 h-px bg-zinc-800" />
      </div>
      <div className="space-y-8">{children}</div>
    </div>
  )
}

function RestoreBackupControl({ available, backup }: { available: boolean; backup: BackupExportState }) {
  const [selected, setSelected] = useState<{ json: string; createdAt: string } | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [validating, setValidating] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const selectionSequence = useRef(0)

  async function chooseFile(file: File | undefined) {
    const sequence = ++selectionSequence.current
    setSelected(null)
    setConfirmed(false)
    setValidating(Boolean(file))
    setError(null)
    if (!file) return
    try {
      const { json, backup: validated } = await readBackupFile(file)
      if (sequence === selectionSequence.current) setSelected({ json, createdAt: validated.createdAt })
    } catch (cause) {
      if (sequence === selectionSequence.current) setError(cause instanceof Error ? cause.message : 'Could not read the backup file.')
    } finally {
      if (sequence === selectionSequence.current) setValidating(false)
    }
  }

  function beginRestore() {
    if (!selected || !confirmed || validating || starting || !available || backup.busy) return
    setStarting(true)
    try {
      replaceWithRestoreStartup(selected.json)
    } catch (cause) {
      setStarting(false)
      setError(cause instanceof Error ? cause.message : 'Could not start restoration.')
    }
  }

  return <section>
    <h3 className="font-semibold text-zinc-100 mb-1">Restore backup</h3>
    <p className="text-sm text-zinc-500 mb-3">Close other Memo tabs before restoring. Restoration replaces your current Memo data and settings on this device.</p>
    <label className="block text-sm text-zinc-300">
      Choose a Memo backup file
      <input type="file" accept=".json,application/json" onChange={event => { void chooseFile(event.currentTarget.files?.[0]) }} className="mt-2 block w-full text-sm" disabled={!available || backup.busy || starting} />
    </label>
    {validating && <p role="status" className="mt-3 text-sm text-cyan-200">Checking backup...</p>}
    {selected && <div className="mt-4 space-y-3">
      <p className="text-sm text-cyan-200">Backup date: {new Date(selected.createdAt).toLocaleString()}</p>
      <p className="text-sm text-amber-200">This will replace all application backup data. Records will not be merged. You can download your current data before continuing.</p>
      <button type="button" onClick={() => { void backup.run() }} disabled={!available || backup.busy}
        className="px-3 min-h-[36px] rounded-lg bg-zinc-800 border border-zinc-700 text-zinc-300 text-sm disabled:opacity-50">
        {backup.busy ? 'Creating backup...' : 'Download current data first'}
      </button>
      <label className="flex items-start gap-3 text-sm text-zinc-300">
        <input type="checkbox" checked={confirmed} disabled={validating || starting || backup.busy} onChange={event => setConfirmed(event.currentTarget.checked)} />
        <span>I understand restoration replaces my current Memo data.</span>
      </label>
      <button type="button" onClick={beginRestore} disabled={!confirmed || validating || starting || !available || backup.busy}
        className="px-3 min-h-[36px] rounded-lg bg-rose-800 border border-rose-700 text-zinc-100 text-sm disabled:opacity-50">
        Restore backup
      </button>
    </div>}
    {error && <p role="alert" className="text-sm text-rose-400 mt-3">Restore failed: {error}</p>}
  </section>
}
