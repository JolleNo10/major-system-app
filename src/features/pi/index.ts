// Required architecture before modification:
// docs/architecture/features/PI.md
//
// Public interface of the pi feature. External code (app/ and other
// features) imports from '@/features/pi'; everything else in this folder
// is internal. Keep this surface small.

export { PiDrill } from '@/features/pi/PiDrill'
export { DIGITS_PER_SEGMENT, PI_DIGIT_COUNT } from '@/features/pi/shared/piSegments'
export { bestFromStartReach, bestReach, loadPiSessions, type PiPositionStat, type PiSession, rankPiPositions } from '@/features/pi/shared/piStats'
