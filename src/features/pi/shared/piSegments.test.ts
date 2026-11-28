import { describe, it, expect } from 'vitest'
import { PI_PAIRS } from '@/features/pi/shared/piDigits'
import {
  PAIRS_PER_SEGMENT, DIGITS_PER_SEGMENT, segmentAnchorPos, segmentIndexForPosition,
  isSegmentAnchor, segmentPairRange, segmentPairs, pairDigitRange, wholeSegmentCount,
  segmentDigitRange, segmentAnchorPairs, segmentResultsFromRun,
} from '@/features/pi/shared/piSegments'

describe('canonical segment geometry', () => {
  it('defines ten pairs and derives twenty digits per segment', () => {
    expect(PAIRS_PER_SEGMENT).toBe(10)
    expect(DIGITS_PER_SEGMENT).toBe(PAIRS_PER_SEGMENT * 2)
  })

  it('maps one-based pair positions to zero-based segments', () => {
    expect([1, 10, 11, 20, 21].map(segmentIndexForPosition)).toEqual([0, 0, 1, 1, 2])
  })

  it('recognizes only valid positive integer anchors', () => {
    expect([1, 11, 21].map(isSegmentAnchor)).toEqual([true, true, true])
    expect([0, -9, 2, 1.5].map(isSegmentAnchor)).toEqual([false, false, false, false])
  })

  it('maps segment indices to opening pair positions', () => {
    expect(segmentAnchorPos(0)).toBe(1)
    expect(segmentAnchorPos(3)).toBe(31)
  })

  it('returns inclusive one-based pair ranges', () => {
    expect(segmentPairRange(0)).toEqual([1, 10])
    expect(segmentPairRange(3)).toEqual([31, 40])
    expect(segmentPairRange(1, 3)).toEqual([11, 40])
  })

  it('returns inclusive decimal digit ranges for pairs and segments', () => {
    expect(pairDigitRange(1)).toEqual([1, 2])
    expect(pairDigitRange(31)).toEqual([61, 62])
    expect(pairDigitRange(11, 40)).toEqual([21, 80])
    expect(segmentDigitRange(0)).toEqual([1, 20])
    expect(segmentDigitRange(3)).toEqual([61, 80])
    const [, prevEnd] = segmentDigitRange(4)
    const [nextStart] = segmentDigitRange(5)
    expect(nextStart).toBe(prevEnd + 1)
  })

  it('extracts selected segment pairs and truncates at available data', () => {
    expect(segmentPairs(0)).toEqual(PI_PAIRS.slice(0, 10))
    expect(segmentPairs(1, 2)).toEqual(PI_PAIRS.slice(10, 30))
    const lastSegment = Math.floor((PI_PAIRS.length - 1) / PAIRS_PER_SEGMENT)
    expect(segmentPairs(lastSegment)).toEqual(
      PI_PAIRS.slice(lastSegment * PAIRS_PER_SEGMENT),
    )
    expect(segmentPairs(lastSegment, lastSegment + 1)).toEqual(
      PI_PAIRS.slice(lastSegment * PAIRS_PER_SEGMENT),
    )
  })

  it('counts complete segments while ignoring trailing partial pairs', () => {
    expect(wholeSegmentCount(0)).toBe(0)
    expect(wholeSegmentCount(9)).toBe(0)
    expect(wholeSegmentCount(10)).toBe(1)
    expect(wholeSegmentCount(29)).toBe(2)
  })
})

describe('segmentAnchorPairs', () => {
  it('reads opening pairs for consecutive segments', () => {
    expect(segmentAnchorPairs(0, 3)).toEqual([PI_PAIRS[0], PI_PAIRS[10], PI_PAIRS[20]])
  })

  it('starts at the requested segment and truncates past Pi data', () => {
    expect(segmentAnchorPairs(3, 2)).toEqual([PI_PAIRS[30], PI_PAIRS[40]])
    const lastSeg = Math.floor((PI_PAIRS.length - 1) / PAIRS_PER_SEGMENT)
    expect(segmentAnchorPairs(lastSeg, 5).length).toBeLessThanOrEqual(5)
    expect(segmentAnchorPairs(lastSeg + 10, 3)).toEqual([])
  })

  it('returns nothing for a zero-length run', () => {
    expect(segmentAnchorPairs(2, 0)).toEqual([])
  })
})

describe('segmentResultsFromRun', () => {
  it('returns nothing for empty or invalid-anchor runs', () => {
    expect(segmentResultsFromRun(1, [])).toEqual([])
    expect(segmentResultsFromRun(0, Array(10).fill(true))).toEqual([])
    expect(segmentResultsFromRun(1.5, Array(10).fill(true))).toEqual([])
  })

  it('includes a complete aligned segment but excludes partial leading and trailing spans', () => {
    expect(segmentResultsFromRun(1, Array(10).fill(true))).toEqual([{ seg: 0, ok: true }])
    expect(segmentResultsFromRun(1, Array(9).fill(true))).toEqual([])
    expect(segmentResultsFromRun(1, Array(15).fill(true))).toEqual([{ seg: 0, ok: true }])
    expect(segmentResultsFromRun(11, Array(10).fill(true))).toEqual([{ seg: 1, ok: true }])
  })

  it('includes fully covered segments in non-aligned runs without requiring aligned starts', () => {
    expect(segmentResultsFromRun(2, Array(10).fill(true))).toEqual([])
    expect(segmentResultsFromRun(2, Array(19).fill(true))).toEqual([{ seg: 1, ok: true }])
    expect(segmentResultsFromRun(2, Array(29).fill(true))).toEqual([
      { seg: 1, ok: true }, { seg: 2, ok: true },
    ])
  })

  it('keeps each complete segment outcome binary and independent', () => {
    const correctness = [...Array(10).fill(true), ...Array(10).fill(true)]
    correctness[15] = false
    expect(segmentResultsFromRun(1, correctness)).toEqual([
      { seg: 0, ok: true }, { seg: 1, ok: false },
    ])
  })
})
