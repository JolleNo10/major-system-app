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
  request and transaction helpers. Its public surface is `hasIdb`, `getDb()`,
  `reqToPromise()`, and `txDone()`. It has no imports from scoring, app, or
  feature modules.
- `scoring/` owns shared Major/Pi scoring and attempt evidence, including
  per-item SM-2 state, timing adjustment, round scheduling, statistics, and
  related hooks. `attemptStore.ts` owns attempt persistence and retention. It
  exposes strict `addAttemptRawOrThrow` and `getAllAttemptsOrThrow` APIs for
  durable operations, plus best-effort `addAttemptRaw`, `getAttempts*`, and
  `getAllAttempts` APIs for interactive consumers. New writes use the fixed
  90-day window and 200-attempt per-key cap.
- `attemptStore.ts` also owns conversion of historical attempts embedded in
  localStorage. Attempt reads and writes share a cached readiness promise that
  waits for this conversion attempt after the database opens.
- `storage.ts` provides guarded localStorage reads/writes; it does not assign
  ownership of keys or schemas.
- `ui/` owns reusable answer controls and primitives. It must remain free of
  feature concepts. `overlayGuard.ts` is domain-neutral coordination used to
  suppress global answer shortcuts while an app overlay is open.
- `cards.ts`, `wordsCsv.ts`, `answerMatch.ts`, and `types.ts` contain small
  domain-neutral contracts used by multiple features or by core itself.
- `createWordStore.tsx` owns the generic shipped/saved/trial layered-record
  mechanism; each feature instance owns its content and storage keys.

## Decision rules

- Feature milestones, workflow phases, progress, and instructional policy stay
  in their owning features. Shared attempt records preserve arbitrary metadata
  without interpreting feature-specific or retired fields.
- Memo uses its established scoring infrastructure and feature-owned progress
  models. A parallel generic learning framework was rejected because the
  remaining workflows have no consumers for it and already own their learning
  semantics.
- Scheduling constants and algorithms used by existing drills stay in
  `scoring/`; feature-specific eligibility, batching, and completion rules stay
  in the feature caller.
- A reusable UI component accepts data and callbacks. It must not import a
  feature store or encode workflow policy.
- `safeSet`/`safeRemove` make localStorage failure non-fatal. User-authored
  IndexedDB writes may deliberately propagate quota errors so the UI can report
  them.

Unless stated otherwise, arrows mean dependency:

```mermaid
flowchart TD
    Feature["Feature semantics and adapters"] --> Scoring["core/scoring"]
    Feature --> UI["core/ui"]
    Scoring --> AttemptStore["core/scoring/attemptStore.ts"]
    Scoring --> Storage["core/storage"]
    AttemptStore --> IndexedDb["core/indexedDb.ts"]
    PiStories["Pi story persistence"] --> IndexedDb
```

Scoring and Pi story persistence each use the neutral IndexedDB infrastructure
directly. See [PERSISTENCE.md](PERSISTENCE.md) for the database schema and
attempt readiness contract.

## Invariants

- No `core/` import from `app/` or `features/`.
- Core identities are opaque strings; feature meaning is not parsed in core.
- The shared `Attempt` contract in `scoring/itemStore.ts` supports active
  attempt consumers. Attempt records preserve arbitrary persisted metadata;
  scoring does not interpret retired or feature-specific metadata fields.
- Existing shared APIs are expanded only for a concrete cross-feature need.

## Source anchors

- `src/core/indexedDb.ts`
- `src/core/scoring/roundScheduler.ts`
- `src/core/scoring/attemptStore.ts`
- `src/core/createWordStore.tsx`
- `src/core/storage.ts`
- `src/core/ui/`

## Historical rationale

The former shared-learning boundary was recorded in archived ADR 0005. The
rules above are authoritative. The record explains how they came about.
