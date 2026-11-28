// @vitest-environment jsdom

import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { putMnemonic, getMnemonicsOrThrow } from '@/core/mnemonics/mnemonicStore'
import { getAllAttemptsOrThrow, recordAttemptOrThrow } from '@/core/learning'
import { readDataModelVersion, writeDataModelVersion } from './dataModelVersion'
import { CURRENT_DATA_MODEL_VERSION, APP_DATA_MIGRATIONS } from './migrationRegistry'
import { runDataMigrations } from './migrationRunner'

describe('application data-migration registry', () => {
  it('derives current model version from the single initial registered migration', () => {
    expect(APP_DATA_MIGRATIONS.map(({ fromVersion, toVersion }) => [fromVersion, toVersion])).toEqual([[0, 1]])
    expect(CURRENT_DATA_MODEL_VERSION).toBe(1)
  })

  it('advances the marker and preserves stored geography and Major System data', async () => {
    await recordAttemptOrThrow('world-countries:country-to-capital:NO', {
      at: 100, ok: true, ms: 500, evidenceKind: 'recall',
    })
    await recordAttemptOrThrow('enc:12', { at: 200, ok: false, ms: 800 })
    const mnemonic = { targetId: 'geo:country:NO', text: 'Personal association', image: null, updatedAt: 100 }
    await putMnemonic(mnemonic)
    const savedOrder = '{"continentOrder":["europe"],"updatedAt":100}'
    localStorage.setItem('world-countries-world-metadata', savedOrder)
    const attempts = await getAllAttemptsOrThrow()

    expect(readDataModelVersion()).toBe(0)
    await expect(runDataMigrations(0, APP_DATA_MIGRATIONS, writeDataModelVersion)).resolves.toBe(1)

    expect(readDataModelVersion()).toBe(1)
    expect(await getAllAttemptsOrThrow()).toEqual(attempts)
    expect(await getMnemonicsOrThrow()).toEqual([mnemonic])
    expect(localStorage.getItem('world-countries-world-metadata')).toBe(savedOrder)
  })
})
