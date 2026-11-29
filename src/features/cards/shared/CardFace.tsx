import type { Card } from '@/features/cards/shared/cards'

export function CardFace({ card, variant = 'themed', className = '' }: {
  card: Card
  variant?: 'themed' | 'pao' | 'pao-compact'
  className?: string
}) {
  const compact = variant === 'pao-compact'
  const themed = variant === 'themed'
  const color = card.red ? 'text-rose-500' : 'text-zinc-900'

  return (
    <div className={`relative flex flex-col items-center justify-center ${compact ? 'w-20 h-28' : 'w-36 h-52'} rounded-2xl bg-zinc-100 shadow-2xl border-2 border-zinc-300 select-none ${className}`}>
      <div className={`absolute ${themed ? 'top-2.5 left-3' : 'top-2 left-2'} flex flex-col items-center leading-none ${color}`}>
        <span className={`${themed ? 'text-base' : 'text-xs'} font-black`}>{card.rank}</span>
        <span className={themed ? 'text-sm' : 'text-[10px]'}>{card.suit}</span>
      </div>
      <span className={`${compact ? 'text-3xl' : 'text-6xl'} ${color}`}>{card.suit}</span>
      <span className={`${compact ? 'text-xl' : 'text-3xl'} font-black mt-0.5 ${color}`}>{card.rank}</span>
      <div className={`absolute ${themed ? 'bottom-2.5 right-3' : 'bottom-2 right-2'} flex flex-col items-center leading-none rotate-180 ${color}`}>
        <span className={`${themed ? 'text-base' : 'text-xs'} font-black`}>{card.rank}</span>
        <span className={themed ? 'text-sm' : 'text-[10px]'}>{card.suit}</span>
      </div>
    </div>
  )
}
