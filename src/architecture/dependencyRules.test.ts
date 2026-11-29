import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { findDependencyViolations, scanSourceDependencies, type DependencySourceFile } from './dependencyRules'

describe('documented dependency boundaries', () => {
  it('keeps runtime source within the documented dependency rules', () => {
    const sourceRoot = fileURLToPath(new URL('../', import.meta.url))
    expect(scanSourceDependencies(sourceRoot)).toEqual([])
  })

  it('rejects forbidden ownership edges and allows documented integration points', () => {
    const files: DependencySourceFile[] = [
      { path: 'src/core/storage.ts', source: "import { x } from '@/app/settings/settings'" },
      { path: 'src/core/reader.ts', source: "import type { X } from '@/features/cards'" },
      { path: 'src/app/App.tsx', source: "import { x } from '@/features/pi/shared/piStats'" },
      { path: 'src/app/modes.tsx', source: "import { x } from '../features/cards/pao/PaoCardsContext'" },
      { path: 'src/features/cards/a.ts', source: "import { x } from '@/app/App'" },
      { path: 'src/features/cards/b.ts', source: "import type { X } from '../../app/modes'" },
      { path: 'src/app/allowed.ts', source: "import { p } from '@/features/pi'; import { c } from '@/features/cards/index.ts'; import { m } from '../features/major-system/index'" },
      {
        path: 'src/features/cards/settings.ts',
        source: `
          import { x } from '@/app/settings/SettingsContext'
          import { x2 } from '../../app/settings/SettingsContext.tsx'
          import type { L } from '../../app/layout/PageLayoutContext'
          import type { L2 } from '@/app/layout/PageLayoutContext.tsx'
          import { Overlay } from '@/app/layout/Overlay.tsx'
          import { Overlay2 } from '../../app/layout/Overlay'
        `,
      },
      { path: 'src/features/pi/allowed.ts', source: "import { x } from '@/features/major-system/index'" },
      { path: 'src/features/pi/private.ts', source: "import { x } from '../../features/major-system/words'" },
      { path: 'src/features/cards/sibling.ts', source: "import type { X } from '@/features/pi'" },
      { path: 'src/features/cards/shared/internal.ts', source: "import { x } from './cards'; import { y } from '../pao/triples'" },
    ]

    expect(findDependencyViolations(files).map(({ source, target, kind }) => ({ source, target, kind }))).toEqual([
      { source: 'src/core/storage.ts', target: 'src/app/settings/settings', kind: 'core-to-app' },
      { source: 'src/core/reader.ts', target: 'src/features/cards', kind: 'core-to-feature' },
      { source: 'src/app/App.tsx', target: 'src/features/pi/shared/piStats', kind: 'app-to-feature-internal' },
      { source: 'src/app/modes.tsx', target: 'src/features/cards/pao/PaoCardsContext', kind: 'app-to-feature-internal' },
      { source: 'src/features/cards/a.ts', target: 'src/app/App', kind: 'feature-to-app' },
      { source: 'src/features/cards/b.ts', target: 'src/app/modes', kind: 'feature-to-app' },
      { source: 'src/features/pi/private.ts', target: 'src/features/major-system/words', kind: 'feature-to-sibling' },
      { source: 'src/features/cards/sibling.ts', target: 'src/features/pi', kind: 'feature-to-sibling' },
    ])
  })

  it('extracts import and re-export syntax while ignoring comments and strings', () => {
    const files: DependencySourceFile[] = [
      {
        path: 'src/app/ast.ts',
        source: `
          // import { ignored } from '@/features/pi/internal'
          const text = "import('@/features/cards/internal')"
          import type { PiStats } from '@/features/pi/shared/piStats'
          import '@/features/cards/shared/register'
          export { x } from '@/features/major-system/itemStore'
          export type { Y } from '../features/pi/internal'
          const lazy = import('@/features/cards/pao/PaoCardsContext')
          type Imported = import('@/features/pi/shared/piStats').PiStats
        `,
      },
    ]

    expect(findDependencyViolations(files).map(({ target, kind }) => ({ target, kind }))).toEqual([
      { target: 'src/features/pi/shared/piStats', kind: 'app-to-feature-internal' },
      { target: 'src/features/cards/shared/register', kind: 'app-to-feature-internal' },
      { target: 'src/features/major-system/itemStore', kind: 'app-to-feature-internal' },
      { target: 'src/features/pi/internal', kind: 'app-to-feature-internal' },
      { target: 'src/features/cards/pao/PaoCardsContext', kind: 'app-to-feature-internal' },
      { target: 'src/features/pi/shared/piStats', kind: 'app-to-feature-internal' },
    ])
  })
})
