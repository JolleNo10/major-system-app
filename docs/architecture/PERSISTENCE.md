# Persistence architecture

## Agent loading

Load this document for any persisted state, browser schema, migration,
reset/delete behavior, stable persisted identifier, or backup/import/export
change. Also load the owning feature architecture. Load [SYSTEM.md](SYSTEM.md)
if ownership or a cross-feature boundary changes and [CORE.md](CORE.md) when a
shared persistence API changes.

## Storage systems and ownership

The application is client-only and uses two browser storage systems:

- localStorage for small synchronous settings, progress, schedules, histories,
  and layered editable dictionaries;
- IndexedDB for append-heavy attempts and user-authored mnemonic images/text.

`src/core/storage.ts` supplies guarded localStorage helpers but does not own
feature keys or record schemas. The module that defines a key owns that state.

## IndexedDB: one connection and version owner

`src/core/scoring/attemptStore.ts` is the single owner of the `major-system`
database, currently version 4. All capabilities using this database call its
`getDb()` and transaction helpers. Never call `indexedDB.open('major-system',
...)` elsewhere: competing connections or versions can block upgrades and hang
runtime work even when typechecks and ordinary tests pass.

The diagram shows ownership; arrows mean "owns":

```mermaid
flowchart TD
    Owner["core/scoring/attemptStore.ts\nDB major-system v4"] --> Attempts["attempts"]
    Owner --> Mnemonics["mnemonics"]
    Owner --> LegacyPi["pi_stories legacy"]
    SharedMnemonic["core/mnemonics/mnemonicStore.ts"] --> Owner
    PiLegacyAdapter["pi/shared/story/piStories.ts"] --> Owner
```

Significant object stores:

| Store | Purpose and identity |
| --- | --- |
| `attempts` | Append-heavy answer evidence keyed by an auto ID and indexed by opaque string `key` and time. New Memo attempts use the fixed 90-day retention window and 200-attempt per-key hard cap. Records may include `evidenceKind` (`recall` or `recognition`), recorded learner-local `localDate`, and opaque `attemptType` provenance; older records may omit these fields. Active identities include `enc:NN`, `dec:NN`, `pi:<position>`, and `piseg:<segment>`; historical `pi:pair:*` and geography namespaces are left untouched. Metadata and namespaces without active runtime consumers remain persisted and are not rewritten by this cleanup. |
| `mnemonics` | Shared user-authored `{targetId, text, image, updatedAt, ...featureMetadata}` records keyed by feature-owned `targetId`. Pi uses the `pi:segment:<index>` namespace. |
| `pi_stories` | Legacy Pi records keyed by zero-based `seg`. Retained for lazy read migration; new writes go to `mnemonics`. |

To add an object store, change `attemptStore.ts`, increment `DB_VERSION`, create
the store in the single `onupgradeneeded` handler behind an
`objectStoreNames.contains()` guard, and test upgrade/idempotence-relevant
behavior. Reuse `getDb()` from the consuming adapter. Do not make a
feature-owned version constant or connection.

## localStorage ownership

Architecturally significant groups are:

| Owner | Keys/state |
| --- | --- |
| `core/scoring` | `major-item-data`, `major-attempts-migrated`, typing-speed state; schemas support Major/Pi scoring consumers. |
| `core/ui` and `app/settings` | Global answer and UI preferences, including app-owned `major-settings`. |
| `app/dataMigrations` | `major-data-model-version`, the application-wide logical user-data version. |
| Major System | `major-word-*`, `major-soundkey-*`, sequence/speed preferences. Layered word and sound-key records use `createWordStore`. |
| Cards | `major-cardword-*`, `major-pao-*`, deck-memo histories, drill/suit/range preferences. Themed and PAO stores are independent even when PAO seeds Person values from Themed. |
| Pi | `major-pi-*` session, selection, memoed/flawless, anchor, story-era, and maintenance state. Exact keys are defined beside their owners. |

Small view preferences need not be catalogued here. Their ownership still
follows the defining module and feature namespace.

## App logical data-model version

`src/app/dataMigrations/` owns the single monotonically increasing logical
data-model marker in localStorage, `major-data-model-version`. Missing or
invalid legacy state is version `0`. The current model is version `1`. This
marker is separate from user preferences in `major-settings` and from the
IndexedDB schema version (`DB_VERSION = 4`) owned by
`src/core/scoring/attemptStore.ts`. Low-level IndexedDB schema upgrades and
storage bootstrap have their own persistence lifecycle.

The registered `0 -> 1` step is now a no-op. The original World Countries
attempt-provenance converter applied only to that feature and was retired
when geography moved to a separate application. Keeping the transition lets
version `0` users advance and keeps version `1` users on a compatible model.

The app gate runs registered steps in order before normal providers
mount. It advances the marker only after each corresponding logical migration
succeeds, including a strict successful marker write. A failure leaves the
last successfully persisted version in place, so retry resumes at that step;
converters must be idempotent/resumable within an individual step. A stored
version newer than the running application's current version is never
downgraded, and normal application code remains gated until a compatible app is
used. Independent feature migration-version keys were rejected because
application data can span multiple features and storage systems, requiring one
compatibility boundary before normal application composition.

## Stable identities

- Major System number keys are fixed-width `00`–`99`; attempt item keys use
  explicit namespaces.
- Pi segment indices are zero-based while pair positions are one-based. Active
  attempt identities are `pi:<position>` and `piseg:<segment>`; historical
  `pi:pair:<position>` records remain untouched. Mnemonic target IDs use the
  separate `pi:segment:<index>` namespace.
- Shared mnemonic target IDs are opaque to core. Feature adapters own namespace
  construction and import validation.

## Migration and isolation rules

- A feature migration may touch only its owned keys/records plus explicitly
  delegated shared records. Never call `localStorage.clear()` in production.
- IndexedDB upgrade work must preserve all existing stores. Store creation is
  idempotent because users can arrive from different historical versions.
- Pi story reads lazily copy legacy `pi_stories` records to `mnemonics`; explicit
  deletion removes both so deleted content cannot reappear.
- Best-effort telemetry/attempt writes may swallow storage failures. Authored
  mnemonic writes propagate failures so editors can report quota problems.
- `attemptStore` exposes strict `addAttemptRawOrThrow` and
  `getAllAttemptsOrThrow` APIs for durable operations. Strict `OrThrow` reads
  and writes treat an unavailable IndexedDB backend as a persistence failure.
  Ordinary interactive `addAttemptRaw` writes and best-effort reads retain
  their non-fatal fallback.

## Historical geography data

Former World Countries attempts and mnemonics remain in IndexedDB, and local
storage retains the feature's preferences, custom order, learning milestones,
membership history, and Recite progress. Memo no longer interprets or writes
those records. Automatic deletion was rejected because removing the source
code is independent of retaining data for recovery with an older release.

When saving `major-settings`, Memo carries forward any existing values for
`worldCountriesFuzzyAnswerMatching`, `worldCountriesNewItemsPerSet`, and
`worldCountriesIncludedEntityGroups` as opaque legacy properties. They sit
outside the active settings contract. A previously exported file is the
supported transfer mechanism to the separate application.

## Backup, import, and export

- `core/mnemonics/backup.ts` owns generic version-1 mnemonic encoding, including
  Blob/data-URL conversion, but feature adapters validate target namespaces.
- Pi exports shared mnemonic format and accepts both it and the legacy Pi story
  array format.
- Dictionary CSV import/export remains owned by each layered store/parser;
  browser exports never rewrite bundled repository CSV files.

## Source anchors

- `src/app/dataMigrations/migrationRegistry.ts`
- `src/app/settings/settings.ts`
- `src/core/scoring/attemptStore.ts`
- `src/core/storage.ts`
- `src/core/mnemonics/mnemonicStore.ts`
- `src/core/mnemonics/backup.ts`
- `src/features/pi/shared/story/piStories.ts`

## Historical rationale

The shared learning and mnemonic persistence boundaries were decided in
ADR 0005 and ADR 0006, and exposing the single IndexedDB owner as mandatory
agent context in ADR 0012. Those records are archived under
`docs/archive/adr/` and explain how the rules above came about; they do not
restate them.
