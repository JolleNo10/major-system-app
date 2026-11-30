import { getCurrentDataModelVersion, type AppDataMigration } from './migrationRunner'

export const APP_DATA_MIGRATIONS = [
  {
    fromVersion: 0,
    toVersion: 1,
    // Retain the retired no-op step so the app data-model version stays monotonic
    // and existing version-0 data follows the same upgrade contract.
    migrate: () => Promise.resolve(),
  },
] satisfies readonly AppDataMigration[]

export const CURRENT_DATA_MODEL_VERSION = getCurrentDataModelVersion(APP_DATA_MIGRATIONS)
