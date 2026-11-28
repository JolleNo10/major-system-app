import { describe, it, expect } from 'vitest'
import { medianMs } from './scoring'

describe('medianMs', () => {
  it('returns null for an empty array', () => {
    expect(medianMs([])).toBeNull()
  })
  it('returns the middle element for odd length', () => {
    const latencies = [3, 1, 2]
    expect(medianMs(latencies)).toBe(2)
    expect(latencies).toEqual([3, 1, 2])
  })
  it('averages the two middle elements for even length', () => {
    expect(medianMs([1, 2, 3, 4])).toBe(2.5)
  })
})
