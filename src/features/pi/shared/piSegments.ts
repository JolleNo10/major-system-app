import { PI_PAIRS } from '@/features/pi/shared/piDigits'

export const PAIRS_PER_SEGMENT = 10
export const DIGITS_PER_SEGMENT = PAIRS_PER_SEGMENT * 2
export const PI_DIGIT_COUNT = PI_PAIRS.length * 2

export interface PiSegmentRange {
  startSeg: number
  endSeg: number
}


// 1-indexed π position of the segment's first pair (seg 0 → 1, seg 3 → 31).
export function segmentAnchorPos(seg: number): number {
  return seg * PAIRS_PER_SEGMENT + 1
}

export function segmentIndexForPosition(position: number): number {
  return Math.floor((position - 1) / PAIRS_PER_SEGMENT)
}

export function isSegmentAnchor(position: number): boolean {
  return Number.isInteger(position) && position > 0
    && (position - 1) % PAIRS_PER_SEGMENT === 0
}

export function segmentPairRange(startSeg: number, endSeg = startSeg): [number, number] {
  return [segmentAnchorPos(startSeg), segmentAnchorPos(endSeg + 1) - 1]
}

export function segmentPairs(startSeg: number, endSeg = startSeg): string[] {
  const [startPosition, endPosition] = segmentPairRange(startSeg, endSeg)
  return PI_PAIRS.slice(startPosition - 1, endPosition)
}

export function pairDigitRange(startPosition: number, endPosition = startPosition): [number, number] {
  return [startPosition * 2 - 1, endPosition * 2]
}

export function wholeSegmentCount(pairCount: number): number {
  return Math.floor(pairCount / PAIRS_PER_SEGMENT)
}

// Inclusive 1-indexed decimal-digit range the segment covers (seg 3 → [61, 80]).
export function segmentDigitRange(seg: number): [number, number] {
  return pairDigitRange(...segmentPairRange(seg))
}

// The opening pair of `count` consecutive segments starting at `startSeg`.
// Truncated if the range runs past the end of the π data.
export function segmentAnchorPairs(startSeg: number, count: number): string[] {
  const pairs: string[] = []
  for (let seg = startSeg; seg < startSeg + count; seg++) {
    const pair = PI_PAIRS[segmentAnchorPos(seg) - 1]
    if (pair === undefined) break
    pairs.push(pair)
  }
  return pairs
}

// Return pass/fail outcomes for every complete segment contained in a run.
// correctness[i] is the outcome at pair position anchor + i.
export function segmentResultsFromRun(
  anchor: number,
  correctness: readonly boolean[],
): { seg: number; ok: boolean }[] {
  if (!Number.isInteger(anchor) || anchor <= 0 || correctness.length === 0) return []

  const lastPosition = anchor + correctness.length - 1
  const firstSeg = Math.ceil((anchor - 1) / PAIRS_PER_SEGMENT)
  const lastSeg = segmentIndexForPosition(lastPosition - PAIRS_PER_SEGMENT + 1)
  const results: { seg: number; ok: boolean }[] = []
  for (let seg = firstSeg; seg <= lastSeg; seg++) {
    const start = segmentAnchorPos(seg) - anchor
    results.push({ seg, ok: correctness.slice(start, start + PAIRS_PER_SEGMENT).every(Boolean) })
  }
  return results
}
