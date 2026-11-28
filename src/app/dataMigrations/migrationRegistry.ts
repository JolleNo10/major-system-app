import { getCurrentDataModelVersion, type AppDataMigration } from './migrationRunner'

export const APP_DATA_MIGRATIONS = [
  {
    fromVersion: 0,
    toVersion: 1,
    title: 'Finalize data compatibility',
    // The original converter only updated the removed World Countries feature.
    // Keep this retired step to preserve the monotonic app data-model version.
    migrate: () => Promise.resolve(),
  },
] satisfies readonly AppDataMigration[]

export const CURRENT_DATA_MODEL_VERSION = getCurrentDataModelVersion(APP_DATA_MIGRATIONS)
