import { describe, expect, it, vi } from 'vitest'
import { getCurrentDataModelVersion, runDataMigrations, type AppDataMigration } from './migrationRunner'

function migration(fromVersion: number, migrate: () => Promise<void>): AppDataMigration {
  return {
    fromVersion,
    toVersion: fromVersion + 1,
    migrate,
  }
}

describe('app data-migration runner', () => {
  it('validates an ordered, contiguous forward-only chain', () => {
    const chain = [migration(0, async () => undefined), migration(1, async () => undefined)]
    expect(getCurrentDataModelVersion(chain)).toBe(2)
    expect(() => getCurrentDataModelVersion([
      migration(0, async () => undefined),
      migration(2, async () => undefined),
    ])).toThrow('contiguous chain')
  })

  it.each([
    { fromVersion: -1, toVersion: 0 },
    { fromVersion: 0, toVersion: 0 },
    { fromVersion: 0, toVersion: -1 },
    { fromVersion: 0, toVersion: 2 },
    { fromVersion: 0.5, toVersion: 1 },
    { fromVersion: 0, toVersion: Number.MAX_SAFE_INTEGER + 1 },
  ])('rejects invalid migration endpoints ($fromVersion -> $toVersion)', versions => {
    expect(() => getCurrentDataModelVersion([{ ...versions, migrate: async () => undefined }])).toThrow()
  })

  it('rejects a migration without a callable converter', () => {
    const incomplete = { fromVersion: 0, toVersion: 1 } as AppDataMigration
    expect(() => getCurrentDataModelVersion([incomplete])).toThrow('is incomplete')
  })

  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid saved model version %s without mutations',
    async version => {
      const migrate = vi.fn(async () => undefined)
      const persist = vi.fn()
      await expect(runDataMigrations(version, [migration(0, migrate)], persist)).rejects.toThrow('version is invalid')
      expect(migrate).not.toHaveBeenCalled()
      expect(persist).not.toHaveBeenCalled()
    },
  )

  it('commits every successful step and resumes at the first incomplete step', async () => {
    let persistedVersion = 0
    let failSecond = true
    const order: string[] = []
    const first = migration(0, async () => { order.push('0->1') })
    const second = migration(1, async () => {
      expect(persistedVersion).toBe(1)
      order.push('1->2')
      if (failSecond) throw new Error('second step failed')
    })
    const third = migration(2, async () => {
      expect(persistedVersion).toBe(2)
      order.push('2->3')
    })
    const chain = [first, second, third]
    const persist = vi.fn(async (version: number) => { persistedVersion = version })

    await expect(runDataMigrations(0, chain, persist)).rejects.toThrow('second step failed')
    expect(order).toEqual(['0->1', '1->2'])
    expect(persistedVersion).toBe(1)
    expect(persist.mock.calls.map(([version]) => version)).toEqual([1])

    failSecond = false
    await expect(runDataMigrations(persistedVersion, chain, persist)).resolves.toBe(3)
    expect(order).toEqual(['0->1', '1->2', '1->2', '2->3'])
    expect(persist.mock.calls.map(([version]) => version)).toEqual([1, 2, 3])
    expect(persistedVersion).toBe(3)
  })

  it('does not downgrade data written by a newer model', async () => {
    const migrate = vi.fn(async () => undefined)
    const persist = vi.fn(async () => undefined)
    await expect(runDataMigrations(4, [migration(0, migrate)], persist)).rejects.toThrow('newer version')
    expect(migrate).not.toHaveBeenCalled()
    expect(persist).not.toHaveBeenCalled()
  })
})
