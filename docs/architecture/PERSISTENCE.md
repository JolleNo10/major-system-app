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
- IndexedDB for append-heavy attempts and user-authored Pi stories and images.

`src/core/storage.ts` supplies guarded localStorage helpers but does not own
feature keys or record schemas. The module that defines a key owns that state.

## IndexedDB: one connection and version owner

`src/core/indexedDb.ts` owns the single `major-system` connection, version 4
schema, and request and transaction primitives. Production consumers use its
cached `getDb()`, which opens the database lazily and resolves after any schema
upgrade completes. Competing connections or versions can block upgrades.

Attempt conversion and retention belong to scoring. Pi owns story records and
their persistence policy. Keeping the connection in the attempt store would
make unrelated authored-content persistence depend on scoring and could
trigger historical attempt conversion during story access. A generic database
repository would move record semantics and persistence policies away from
their owners.

```mermaid
flowchart TD
    Owner["core/indexedDb.ts<br/>DB major-system v4"] -->|owns schema| Attempts["attempts"]
    Owner -->|owns schema| Mnemonics["mnemonics"]
    Owner -->|owns schema| LegacyPi["pi_stories"]
    AttemptStore["core/scoring/attemptStore.ts"] -->|reuses connection| Owner
    PiStories["pi/shared/story/piStories.ts"] -->|reuses connection| Owner
```

Significant object stores:

| Store | Purpose and identity |
| --- | --- |
| `attempts` | Append-heavy answer evidence keyed by an auto ID and indexed by opaque string `key` and time. New Memo attempts use the fixed 90-day retention window and 200-attempt per-key hard cap. Records may include `evidenceKind` (`recall` or `recognition`), recorded learner-local `localDate`, and opaque `attemptType` provenance; older records may omit these fields. Active identities include `enc:NN`, `dec:NN`, `pi:<position>`, and `piseg:<segment>`; historical `pi:pair:*` and other opaque namespaces are left untouched. Metadata and namespaces without active runtime consumers remain persisted and are not rewritten by this cleanup. |
| `mnemonics` | Canonical Pi stories stored as `{targetId, text, image, updatedAt}`, keyed by `pi:segment:<zero-based segment>`. Unrelated historical records and opaque metadata can also remain in this store. |
| `pi_stories` | Legacy Pi records keyed by zero-based `seg`. This store is retained as a read-only fallback during story reads. Explicit deletion removes both representations. |

The `attempts` store uses the auto-incrementing `id` key path. Its indices
are `by_key` on `key`, `by_at` on `at`, and `by_key_at` on `[key, at]`.
The `mnemonics` and `pi_stories` key paths are `targetId` and `seg`.

For a future object-store addition, increment `DB_SCHEMA_VERSION` in `indexedDb.ts`
and add guarded creation to its single `onupgradeneeded` handler. Test upgrades
from historical versions, including incomplete schemas. The v3 upgrade
backfilled `pi_stories` for databases that reached v2 without it. The v4
upgrade added `mnemonics`. The guarded creation paths still handle both
missing stores while preserving existing stores and records.

## Historical attempt readiness

`src/core/scoring/attemptStore.ts` owns conversion of attempts embedded in
`major-item-data`. Startup begins one cached migration readiness result after the
database opens. The conversion honors the existing `major-attempts-migrated`
marker, preserves opaque attempt fields and item metadata, and strips imported
attempt arrays from localStorage after the IndexedDB transaction completes.
Ordinary training APIs wait for this attempt but remain best-effort if it fails.
Strict `waitForAttemptReadiness()` only observes the existing result: it rejects
if initialization has not started or did not complete successfully, and never
starts or retries migration. Direct `getDb()` consumers, including Pi stories,
use the database independently of attempt readiness.

## localStorage ownership

Architecturally significant groups are:

| Owner | Keys/state |
| --- | --- |
| `core/scoring/attemptStore.ts` | `major-attempts-migrated` and the historical conversion of attempts embedded in `major-item-data`. |
| `core/scoring/typingSpeed.ts` | Typing-speed state (`major-typing-speed`, `major-typing-speed-digit`). |
| `core/ui` and `app/settings` | Global answer and UI preferences, including app-owned `major-settings`. |
| `app/dataMigrations` | `major-data-model-version`, the application-wide logical user-data version. |
| Major System | `major-item-data` active item records, `major-word-*`, `major-soundkey-*`, sequence/speed preferences. Layered word and sound-key records use `createWordStore`. |
| Cards | `major-cardword-*`, `major-pao-*`, deck-memo histories, drill/suit/range preferences. Themed and PAO stores are independent even when PAO seeds Person values from Themed. |
| Pi | `major-pi-*` session, selection, memoed/flawless, anchor, and story-era state, plus `major-pi-maintain` segment maintenance records. Exact keys are defined beside their owners. |

Small view preferences need not be catalogued here. Their ownership still
follows the defining module and feature namespace.

## App logical data-model version

`src/app/dataMigrations/` owns the single monotonically increasing logical
data-model marker in localStorage, `major-data-model-version`. Missing or
invalid legacy state is version `0`. The current model is version `1`. This
marker is separate from user preferences in `major-settings` and from the
IndexedDB schema version (`DB_SCHEMA_VERSION = 4`) owned by
`src/core/indexedDb.ts`. `src/app/App.tsx` starts ordinary best-effort attempt
initialization from its mount effect after the compatibility gate succeeds.
Logical migrations that need persistence for a conversion may call the
relevant persistence APIs explicitly. The shared connection and low-level
schema upgrades stay with the database owner.

The registered `0 -> 1` step is a retired no-op. Keeping the transition lets
version `0` users advance while preserving the monotonic version contract and
keeps version `1` users on a compatible model.

The application-wide gate automatically runs pending registered steps in
order. Each step requires a successful conversion and a strict marker write
before another step can start or normal providers and feature composition can
mount. Failures block startup and require an explicit retry. Retry reads the
marker again and resumes from the last successfully persisted version, so each
converter must be safe to rerun after an incomplete step. A newer saved model
blocks startup and is never downgraded. In that state, the gate offers manual
application updates through the same app-owned PWA coordinator used by normal
settings. Application updates leave the marker and learning data untouched, and
a restart must pass through the compatibility gate again. The gate offers
application updates only in the newer-data state, so they cannot interrupt
migration execution or retry.

Manual confirmation was removed because this required startup operation offers
no meaningful user choice. Application-wide logical versioning remains in
place for future cross-feature conversions and downgrade protection.
Independent feature migration-version keys were rejected because data spans
multiple features and storage systems and needs one compatibility boundary
before normal application composition.

## Stable identities

- Major System number keys are fixed-width `00`–`99`; attempt item keys use
  explicit namespaces.
- Pi segment indices are zero-based while pair positions are one-based. Active
  attempt identities are `pi:<position>` and `piseg:<segment>`; historical
  `pi:pair:<position>` records remain untouched. Pi owns and validates the
  separate `pi:segment:<index>` namespace for authored stories. Previously
  accepted IDs with leading zeroes retain their persisted keys. Segment
  indices must be non-negative safe integers so distinct target IDs cannot
  collapse through numeric rounding.

## Migration and isolation rules

- A feature migration may touch only its owned keys/records plus explicitly
  delegated shared records. Never call `localStorage.clear()` in production.
- IndexedDB upgrade work must preserve all existing stores. Store creation is
  idempotent because users can arrive from different historical versions.
- Pi owns active story persistence. Reads use the canonical story from
  `mnemonics` when present, regardless of timestamps, and fall back to
  `pi_stories`. Listing merges both stores by segment and limits canonical reads
  to Pi's target namespace. The ordinary editor read and story indicators are
  best-effort.
- Version-1 imports validate Pi target segments and resolve padded IDs in the
  write transaction: canonical records take precedence, then the first existing
  padded alias in read order, otherwise the incoming ID is retained. Imports
  update that effective record without creating aliases or deleting historical
  keys; sequential equivalent rows leave the last successful content visible.
- Legacy access is read-only until an explicit user write. Lazy copying was
  rejected because both representations remain readable and copies consume
  quota and introduce write races during reads.
- A save writes only the canonical record. An explicit deletion or empty save
  removes the segment from both stores in one readwrite transaction, so a
  failed deletion cannot expose a legacy copy.
- Authored story saves, deletes, and imports propagate storage failures,
  including unavailable IndexedDB. Backup reads are strict so a read failure
  cannot produce a partial backup. Telemetry and ordinary attempt writes
  remain best-effort.
- `attemptStore` exposes strict `addAttemptRawOrThrow` and
  `getAllAttemptsOrThrow` APIs for durable operations. Strict `OrThrow` reads
  and writes treat an unavailable IndexedDB backend as a persistence failure.
  Ordinary interactive `addAttemptRaw` writes and best-effort reads retain
  their non-fatal fallback.

## Historical records and unknown properties

Persistence cleanup does not delete historical records or rewrite namespaces
without active consumers. Record metadata remains opaque unless an active owner
interprets it. Settings loading exposes only active Memo settings; saving
preserves unknown properties from the latest valid object in `major-settings`
and overwrites active settings with their current values. Missing, malformed,
or non-object settings data is treated as an empty object during saves.

## Application-wide backup

`src/app/backup/` owns the portable application backup format, strict snapshot
serialization, and download flow. Its `memo-backup` format version is independent
of the logical data-model and IndexedDB schema versions. Current exports use
format version 2 and record both persisted schema markers in the envelope.

The exact boundary is every localStorage entry whose key starts with `major-`,
plus every record in `attempts`, `mnemonics`, and `pi_stories` from the
existing `major-system` database. Other localStorage keys, databases, browser
caches, service-worker state, and ephemeral React state are excluded. The backup
retains raw localStorage strings, complete stored IndexedDB records and
identities, and opaque historical records without feature interpretation.
Story image Blobs are encoded only in the top-level `image` field of mnemonic
and Pi story records as `{ "$memoBackupBlobV2": true, "mimeType": string,
"base64": string }`; null images remain null. The reserved v2 property is
rejected on ordinary persisted image objects; the tag is specific to backup
format version 2.

Export requires successful completion of the existing attempt-readiness result
without starting or retrying migration. It reads all three stores in one
readonly transaction. A schema mismatch, storage or transaction read failure,
localStorage change during collection, or unsupported JSON value fails the
whole export. The export reserves the shared PWA update coordinator for
collection and download, refusing to start while an update or authorized reload
is active. Restore uses the same reservation for its bounded write operation.
Manual and automatic updates wait while the reservation is held; a pending
automatic startup check resumes on release. localStorage is compared
before and after collection; this detects concurrent changes but does not claim
an atomic snapshot across localStorage and IndexedDB. Export does not write
persisted data.

Before collection, export validates the captured `major-data-model-version`
marker with the existing parser semantics and requires it to equal
`CURRENT_DATA_MODEL_VERSION`. Missing, malformed, older, or newer markers
reject export. The envelope's `dataModelVersion` comes from that validated
snapshot. The database schema must match `DB_SCHEMA_VERSION` and the expected
three stores or export rejects visibly.

All non-image record data must be JSON-compatible and round-trip without
coercion. Unsupported values, cycles, sparse arrays, non-finite numbers,
negative zero, unsafe integers, and values omitted or changed by JSON
serialization reject the export. Restore validates the complete v1 or v2
payload before writes, decodes the two historical v1 image encodings and the
v2 image marker only at story image fields, rejects malformed reserved image
markers, and preserves record identities and opaque metadata. It uses the
shared logical marker parser and rejects backups with unresolved historical
attempt migration state.

Previously downloaded version-1 backups remain supported. The first
version-1 implementation emitted
`{ "type": "blob", "mimeType": string, "base64": string }`, which could be
ambiguous with an opaque user image object; the later implementation emitted
`{ "$memoBackupBlobV1": true, "mimeType": string, "base64": string }`.
Restore recognizes either shape only in a story record's
top-level image field. New exports retain the version-2 reserved marker.

Restore runs in a dedicated startup state before logical migration, settings,
or feature providers mount. Settings validates the selected file and requires
explicit confirmation; it offers the current-data export before replacement
and instructs users to close other Memo tabs. A small
`memo-restore-in-progress` marker is written outside the `major-*` namespace
before destructive writes. Restore replaces the three existing stores in one
readwrite transaction; synchronous request-queue failures abort it before any
localStorage replacement. Restore then strictly removes and rewrites only
`major-*` localStorage entries. Restore does not merge records or apply retention
pruning. Other storage is preserved. The PWA data-operation reservation is
acquired before the marker is written and transfers through the startup
handoff. It is held through failed writes
or until a successful reload is initiated; retry after interruption acquires a
new reservation. The marker is cleared only after both persistence operations
succeed. An interrupted or failed restore keeps startup blocked and lets the
user select and retry a backup. Successful restore reloads the app. There is no automatic rollback or merge.

## Backup, import, and export

- Pi exports the merged effective story collection in `pi-stories.json` as the
  existing `{version: 1, mnemonics: [...]}` envelope. Each entry has
  `targetId`, `text`, and `imageDataUrl`. Images use base64 data URLs with
  their MIME types.
- Pi accepts that envelope with Pi story target IDs and the legacy array of
  `{seg, text, imageDataUrl?}` records. Imports write sequentially, skip empty
  entries, and retain opaque metadata carried by imported version-1 records
  in storage.
- Dictionary CSV import/export remains owned by each layered store/parser;
  browser exports never rewrite bundled repository CSV files.

## Source anchors

- `src/app/dataMigrations/migrationRegistry.ts`
- `src/app/settings/settings.ts`
- `src/core/indexedDb.ts`
- `src/core/scoring/attemptStore.ts`
- `src/core/storage.ts`
- `src/core/scoring/typingSpeed.ts`
- `src/features/major-system/itemStore.ts`
- `src/features/pi/maintain/piMaintainStore.ts`
- `src/features/pi/shared/story/piStories.ts`

## Historical rationale

The shared learning and mnemonic persistence boundaries were decided in
ADR 0005 and ADR 0006, and exposing the single IndexedDB owner as mandatory
agent context in ADR 0012. Those records are archived under
`docs/archive/adr/` and explain how the rules above came about; they do not
restate them.
