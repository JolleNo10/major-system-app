# Shared core architecture

## Agent loading

Load this document before modifying `src/core/`, extracting behavior from a
feature, or changing a shared scoring, storage, or UI contract. Also
load:

- [PERSISTENCE.md](PERSISTENCE.md) for persisted evidence, IndexedDB, storage
  keys, migrations, or backup formats;
- the architecture and concrete source for every affected feature consumer;
- [SYSTEM.md](SYSTEM.md) if ownership or a public/cross-feature boundary moves.

## Placement test

A module belongs in `core/` only when all of these are true:

1. it contains no feature-domain semantics;
2. the abstraction is genuinely feature-independent;
3. it has a concrete cross-feature use or an explicit reason to share now;
4. it does not depend on `app/` or `features/`.

Code that merely looks reusable stays with its owning feature until a real
shared contract exists. Pi pair/segment and PAO-specific concepts must not leak
into `core/`.

## Ownership

- `indexedDb.ts` owns the shared IndexedDB connection, schema upgrades, and
  request and transaction helpers. Its public surface is `DB_SCHEMA_VERSION`,
  `hasIdb`, `getDb()`, `reqToPromise()`, and `txDone()`. It has no imports from
  scoring, app, or
  feature modules.
- `scoring/` owns shared scoring configuration, timing and statistical
  utilities, and ephemeral round scheduling and statistics. `sm2.ts` owns
  `Sm2State`, scheduling defaults, and the SM-2 algorithm. The algorithm
  depends only on scheduling fields and preserves caller-owned record fields.
- `attemptStore.ts` owns the `Attempt` evidence contract, persistence, and
  retention. It accepts opaque string identities and exposes strict
  `addAttemptRawOrThrow` and `getAllAttemptsOrThrow` APIs for durable
  operations, plus best-effort `addAttemptRaw`, `getAttemptsForKey`, and
  `getAllAttempts` APIs for interactive consumers. New writes use the fixed
  90-day window and 200-attempt per-key cap.
- `attemptStore.ts` also owns conversion of historical attempts embedded in
  localStorage. Startup begins one cached migration readiness result after the
  database opens. Ordinary training APIs remain best-effort on migration failure;
  strict `waitForAttemptReadiness()` observes that same result, rejects on
  failure, and never starts or retries the migration.
- `storage.ts` provides guarded localStorage reads/writes; it does not assign
  ownership of keys or schemas.
- `ui/` owns reusable answer controls and primitives. It must remain free of
  feature concepts. `overlayGuard.ts` is domain-neutral coordination used to
  suppress global answer shortcuts while an app overlay is open.
- `wordsCsv.ts`, `answerMatch.ts`, and `types.ts` contain small shared
  contracts. `types.ts` contains the shared `AnswerMode` contract. Card
  primitives and rank selection belong to Cards; application mode identities
  belong to the app registry, and Major System `Direction` belongs to Major
  System. Keeping product identities in core was rejected because it would blur
  ownership without a shared consumer.
- `createWordStore.tsx` owns the generic shipped/saved/trial layered-record
  mechanism; each feature instance owns its content and storage keys. It keeps
  saved and trial layers in one immutable snapshot and persists event-time
  transitions outside React state updaters.

## Decision rules

- Feature-specific learning state, eligibility, ranking, answer recording,
  milestones, and workflow policy belong to their features. Core shares
  algorithms and opaque attempt-evidence infrastructure. Major System owns its
  item records, persistence, and aggregate statistics. Pi owns its segment
  maintenance records. Reusing the complete Major System item model for Pi
  was rejected because their learning evidence and maintenance semantics
  differ. SM-2 requires only scheduling state.
- Memo uses its established scoring infrastructure and feature-owned progress
  models. A parallel generic learning framework was rejected because the
  remaining workflows have no consumers for it and already own their learning
  semantics.
- Scheduling constants and algorithms used by existing drills stay in
  `scoring/`; feature-specific eligibility, batching, and completion rules stay
  in the feature caller.
- Core owns common ephemeral round scheduling and session-score orchestration.
  `useRoundSession` is the React integration seam for `roundScheduler`.
  Feature controllers own question construction, accepted-answer policy,
  persistence, timing policy, and workflow progression. A generic quiz
  controller was rejected because Major System, Themed Cards, and PAO have
  different question structures, scoring orchestration, and progression
  semantics.
- Reusable UI components accept data and callbacks. `WordListGrid` accepts
  optional accuracy counts from its caller. Having the grid load Major System
  statistics was rejected because shared presentation should be independent
  of any particular feature's persistence.
- `safeSet`/`safeRemove` make localStorage failure non-fatal. User-authored
  IndexedDB writes may deliberately propagate quota errors so the UI can report
  them.

Unless stated otherwise, arrows mean dependency:

```mermaid
flowchart TD
    Major["Major System item records, stats, and answer recording"] --> Sm2["core/scoring/sm2.ts"]
    Pi["Pi segment maintenance"] --> Sm2
    Major --> AttemptStore["core/scoring/attemptStore.ts"]
    PiEvidence["Pi attempt recording and statistics"] --> AttemptStore
    Sm2 --> Scoring["core/scoring/scoring.ts"]
    AttemptStore --> Scoring
    AttemptStore --> IndexedDb["core/indexedDb.ts"]
    PiStories["Pi story persistence"] --> IndexedDb
```

Attempt persistence and Pi story persistence each use the neutral IndexedDB
infrastructure directly. See [PERSISTENCE.md](PERSISTENCE.md) for the
database schema and attempt readiness contract.

## Invariants

- No `core/` import from `app/` or `features/`.
- Core identities are opaque strings; feature meaning is not parsed in core.
- Attempt records preserve arbitrary persisted metadata. Scoring treats retired
  and feature-specific metadata fields as opaque.
- Existing shared APIs are expanded only for a concrete cross-feature need.

## Source anchors

- `src/core/indexedDb.ts`
- `src/core/scoring/scoring.ts`
- `src/core/scoring/sm2.ts`
- `src/core/scoring/roundScheduler.ts`
- `src/core/scoring/useRoundSession.ts`
- `src/core/scoring/attemptStore.ts`
- `src/core/createWordStore.tsx`
- `src/core/storage.ts`
- `src/core/ui/WordListGrid.tsx`

## Historical rationale

The former shared-learning boundary was recorded in archived ADR 0005. The
rules above are authoritative. The record explains how they came about.
