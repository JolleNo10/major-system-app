import type { Card } from '@/features/cards/shared/cards'
import { bestRun, filterHistory, fmtDate, fmtDuration, rankLabel, runPct, suitKey, type DeckMemoRun } from './deckMemoHistory'

export function DeckMemoResult({
  deck, results, history, currentRunAt, activeSuits, rankRange, historyEnabled, onRestart, formatTooltip,
}: {
  deck: Card[]
  results: boolean[]
  history: DeckMemoRun[]
  currentRunAt: number | null
  activeSuits: string[]
  rankRange?: [number, number]
  historyEnabled: boolean
  onRestart: (reshuffle: boolean) => void
  formatTooltip: (index: number, card: Card) => string
}) {
  const correct = results.filter(Boolean).length
  const pct = Math.round((correct / deck.length) * 100)
  const configHistory = filterHistory(history, deck.length, activeSuits, rankRange)
  const personalBest = bestRun(history, deck.length, activeSuits, rankRange)
  const isNewBest = !personalBest || pct >= runPct(personalBest)
  const ranks = rankLabel(rankRange)
  const trendColor = (value: number) => value >= 80 ? 'bg-green-500' : value >= 60 ? 'bg-yellow-500' : 'bg-red-500'

  return (
    <div className="flex flex-col items-center gap-6 py-4 w-full max-w-sm mx-auto">
      <div className="text-center">
        <p className="text-4xl font-bold tabular-nums">
          {correct}<span className="text-zinc-500 text-2xl font-normal"> / {deck.length}</span>
        </p>
        <p className="text-zinc-400 text-sm mt-1">{pct}% correct</p>
      </div>
      <div className="flex gap-1.5 flex-wrap justify-center">
        {results.map((ok, index) => (
          <div
            key={index}
            className={`w-3 h-3 rounded-full ${ok ? 'bg-green-500' : 'bg-red-500'}`}
            title={formatTooltip(index, deck[index])}
          />
        ))}
      </div>
      {historyEnabled && (isNewBest ? (
        <p className="text-violet-400 text-sm font-semibold">✨ New best for this config!</p>
      ) : personalBest && (
        <p className="text-zinc-500 text-xs">
          Best ({deck.length} cards {suitKey(activeSuits) || '—'}{ranks && ` ${ranks}`}):&nbsp;
          {personalBest.score}/{personalBest.total} ({runPct(personalBest)}%)&nbsp;·&nbsp;{fmtDate(personalBest.at)}
        </p>
      ))}
      <div className="flex gap-3">
        <button
          onClick={() => onRestart(false)}
          className="px-5 py-2.5 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-zinc-200 font-medium transition-colors"
        >Same order</button>
        <button
          onClick={() => onRestart(true)}
          className="px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-medium transition-colors"
        >Reshuffle</button>
      </div>
      {historyEnabled && history.length > 0 && (
        <div className="w-full space-y-3 pt-1">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-zinc-800" />
            <span className="text-xs text-zinc-600 uppercase tracking-widest">History</span>
            <div className="h-px flex-1 bg-zinc-800" />
          </div>
          {configHistory.length > 1 && (
            <div className="flex gap-0.5 flex-wrap">
              {configHistory.slice(0, 30).map(run => (
                <div
                  key={run.at}
                  className={`w-3 h-3 rounded-sm ${trendColor(runPct(run))} ${run.at === currentRunAt ? 'ring-1 ring-white/60' : ''}`}
                  title={`${fmtDate(run.at)}: ${run.score}/${run.total} (${runPct(run)}%) · ${fmtDuration(run.ms)}`}
                />
              ))}
            </div>
          )}
          <div className="space-y-0.5 max-h-56 overflow-y-auto pr-1">
            {history.slice(0, 30).map(run => {
              const scorePct = runPct(run)
              const current = run.at === currentRunAt
              const isBest = run === personalBest
              const runRanks = rankLabel(run.ranks)
              return (
                <div
                  key={run.at}
                  className={`flex items-center gap-2 text-xs px-2 py-1 rounded border-l-2 ${current ? 'bg-violet-950/50 border-violet-500' : 'border-transparent'}`}
                >
                  <span className="text-zinc-500 shrink-0 w-28">{fmtDate(run.at)}</span>
                  <span className="text-zinc-400 shrink-0">{run.suits.join('')}</span>
                  {runRanks && <span className="text-zinc-600 shrink-0 text-[10px]">{runRanks}</span>}
                  <span className="text-zinc-600 shrink-0 tabular-nums">{run.total}</span>
                  <span className={`tabular-nums font-medium flex-1 ${scorePct >= 80 ? 'text-green-400' : scorePct >= 60 ? 'text-yellow-400' : 'text-red-400'}`}>
                    {run.score}/{run.total}
                  </span>
                  <span className="text-zinc-500 tabular-nums w-7 text-right">{scorePct}%</span>
                  <span className="text-zinc-700 tabular-nums w-8 text-right" title="Duration">{fmtDuration(run.ms)}</span>
                  {isBest && <span className="text-yellow-500 shrink-0" title="Personal best">★</span>}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
