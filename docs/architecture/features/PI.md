# Pi

## Agent loading

Before modifying Pi, read `src/features/pi/AGENTS.md` and this document. Start
from `PiDrill.tsx`, `index.ts`, and the directory owning the requested workflow.
Normally stay in `src/features/pi/` plus direct contracts.

Load additional context only when triggered:

- shared scoring, storage, or UI behavior → [CORE.md](../CORE.md);
- storage, keys, migration, story backup, or IndexedDB →
  [PERSISTENCE.md](../PERSISTENCE.md);
- public exports, Major System integration, settings/layout integration →
  [SYSTEM.md](../SYSTEM.md).

Do not scan Cards for examples.

## Purpose

Pi supports memorizing, reciting, and maintaining decimal digits as fixed-width
two-digit pairs backed by Major System words and optional per-segment stories.
It owns Pi sequence/range rules, workflows, progress, session metrics, stories,
anchor pacing, and maintenance scheduling. It does not own the Major
System word dictionary, global settings/layout, shared scoring, or the shared
IndexedDB connection.

## Entry points

- `PiDrill.tsx` composes Memo, Recite, and Maintain, owns persisted tab and
  maximum-range selection, and publishes header chrome.
- `index.ts` exposes `PiDrill`, selected Pi stats, and read-only
  `PI_DIGIT_COUNT`/`DIGITS_PER_SEGMENT` geometry for the app settings overlay.
  The Pi dataset remains internal.
- `memo/PiMemoTab.tsx`, `recite/PiReciteTab.tsx`, and
  `maintain/PiMaintainTab.tsx` are workflow entries.
- `shared/PiNumberQuiz.tsx` is the reusable Pi answer/result seam.

## Ownership

- `memo/` — segment study/recall, story editing/rails, and image processing.
- `recite/` — Full contiguous recitation, Anchors chain practice, mode/range
  setup, run-history rail, and transition pace.
- `maintain/` owns due-batch selection, per-segment maintenance records,
  scheduling policy, and review UI. It reuses the shared `Sm2State` and SM-2
  algorithm.
- `shared/` — authoritative Pi data and segment geometry in `piDigits.ts` and
  `piSegments.ts`, common quiz mechanics, segment selection/status/progress/stats,
  and reusable Pi UI.
- `shared/story/` — the `PiStory` model, story target IDs, persistence and
  backup, hooks, highlighting, views, and mistake review.

The following diagram shows feature composition, not dependency direction:

```mermaid
flowchart TD
    Pi["PiDrill"] --> Memo["Memo"]
    Pi --> Recite["Recite"]
    Pi --> Maintain["Maintain"]
    Recite --> Full["Full"]
    Recite --> Anchors["Anchors"]
```

For dependencies, `memo/`, `recite/`, and `maintain/` use `shared/`.
`recite/` may advance the maintenance schedule after a whole-segment Full run;
Maintain remains the owner of scheduling semantics. All workflows consume the
Major System word provider through `@/features/major-system`.

## Decision rules

- Tab composition, maximum range, and shared header behavior belong in
  `PiDrill.tsx`.
- Memo teaching, story-authoring UI, and image processing belong in `memo/`.
  Pi owns the entire active story model, persistence, and backups in
  `shared/story/`. The generic mnemonic framework was retired because Pi was
  its sole active consumer. Existing storage and backup formats preserve
  compatibility.
- Full and Anchors behavior stay in their corresponding `recite/` modules;
  common switching belongs in `PiReciteTab`/`ReciteModeToggle`.
- Shared Pi answer mechanics belong in `PiNumberQuiz`; recording policy,
  eligibility, batching, and workflow completion belong in callers.
- Pi-only code belongs in `shared/` only when more than one Pi workflow needs
  it or it is part of the Pi public boundary. Generic scoring, storage, or UI
  behavior must pass the [CORE.md](../CORE.md) placement test.
- `piSegments.ts` is the single owner of Pi segment geometry, coordinate
  conversion, inclusive segment ranges, sequence extraction, and whole-segment
  outcome calculation. Statistics and maintenance consume this shared pure
  domain logic. The coordinate module does not depend on statistics,
  persistence, React, or workflow modules. Defining these rules separately in
  workflows was rejected because it duplicated arithmetic and created a runtime
  dependency cycle.
- Major System owns word selection and editable word persistence. Pi owns the
  sequence and the association of those words with Pi positions/stories.

## Dependencies

- `@/features/major-system` supplies `useWords()`.
- `core/scoring` supplies attempts, SM-2, timing, and quiz helpers.
- Pi story persistence uses the shared IndexedDB connection and transaction
  helpers directly from `core/indexedDb.ts`.
- app settings own maximum digits, answer batch size, and maintenance batch
  size; the Pi public boundary supplies only available digit count and segment
  geometry needed by settings presentation. App layout contracts receive Pi
  header/rail content. Exposing the full Pi dataset for settings was rejected
  because the app only needs these read-only geometry values.

## Persistence

- Active attempt identities have distinct meanings: `pi:<one-based position>`
  records per-pair performance and `piseg:<zero-based segment>` records a
  fully-covered segment try. Historical `pi:pair:<position>` records may remain
  in user storage but are not active runtime identities and are not rewritten.
- `major-pi-sessions` stores capped Full/Practice run summaries. Anchor runs and
  Maintain runs do not create Pi sessions.
- `major-pi-memoed-segs` and `major-pi-recited-segs` are independent sticky
  milestones. Live status derives from segment-try evidence.
- `major-pi-maintain` stores Pi-owned maintenance records keyed by zero-based
  segment. Latency and hint fields remain compatible with historical records.
  Scheduling and eligibility depend on segment results, status, and schedule
  fields. `major-pi-anchor-*` stores Anchors selection and pace. Other
  `major-pi-*` keys are local workflow/view state.
- Story saves use canonical `mnemonics` records keyed by
  `pi:segment:<zero-based segment>`. Reads prefer canonical content and fall
  back to `pi_stories` without copying. Explicit deletion removes both
  representations atomically. Exports include legacy-only stories. Imports
  accept both formats documented in [PERSISTENCE.md](../PERSISTENCE.md).

Load [PERSISTENCE.md](../PERSISTENCE.md) before modifying any of these.

## Public boundary

Outside code imports from `@/features/pi`. The app consumes `PiDrill`, selected
statistics, and the read-only `PI_DIGIT_COUNT` and `DIGITS_PER_SEGMENT` geometry
needed by its settings overlay. `PI_PAIRS` remains internal. Internal workflow
stores, story implementations, segment components, and scheduling helpers
remain private unless a concrete external consumer requires them.

## Invariants

- A pair is one fixed-width two-character `PI_PAIRS` entry. A segment is 10
  pairs/20 digits. Segment indices are zero-based; pair positions/anchors and
  displayed digit ranges are one-based.
- Segment tries and maintenance rescheduling operate on every completely
  covered segment of a contiguous run, including complete interior segments in
  a run with a non-aligned start. Direct flawless-run milestone calculation
  and historical perfect-session recovery require a segment-aligned start.
  `PiReciteFull` also backfills sticky milestones from learned segment status.
- A completed session with `anchor === 1` is Full-from-start; other anchors are
  Practice. From-start records require strict non-zero reach improvement.
- Live segment status comes from recent `piseg:` tries. Memoed and flawlessly
  recited milestones remain separate from live status.
- Whole-segment Recite and Maintain completions both reschedule the per-segment
  maintenance schedule using their binary pass/fail result. Partial runs leave
  segment schedules unchanged.
- Maintain eligibility is recited weak/learned content. New content is excluded
  and breaks contiguous batches.
- Anchors records neither normal Pi attempts nor sessions/segment progress; its
  first answer starts the chain and later answers measure transitions.
- Story records contain freeform text and at most one image. Empty records are
  deleted/skipped and object URLs are revoked.
- `PI_PAIRS` remains internal and fixed-width; `PI_DIGIT_COUNT` derives from
  its length, and settings-derived maximum ranges never exceed available data.

## Source anchors

- `src/features/pi/PiDrill.tsx`
- `src/features/pi/index.ts`
- `src/features/pi/shared/PiNumberQuiz.tsx`
- `src/features/pi/shared/piSegments.ts`
- `src/features/pi/shared/piDigits.ts`
- `src/features/pi/shared/piStats.ts`
- `src/features/pi/shared/story/piStories.ts`
- `src/features/pi/memo/imageResize.ts`
- `src/features/pi/recite/PiReciteFull.tsx`
- `src/features/pi/recite/PiReciteAnchors.tsx`
- `src/features/pi/maintain/piMaintain.ts`
- `src/features/pi/maintain/piMaintainStore.ts`

## Domain vocabulary

- **Pair:** two Pi digits encoded by one Major System word.
- **Position:** the one-based place of a pair in Pi.
- **Segment:** a zero-based block of 10 pairs/20 digits.
- **Anchor:** a segment's opening pair; Anchors trains segment order.
- **Memo:** story/word-chain study and recall without normal timing stats.
- **Recite:** scored recall of a selected contiguous range.
- **Maintain:** due-driven upkeep of previously recited segments.
- **Memoed:** sticky successful Memo milestone.
- **Learned/weak:** live recitation status derived from recent whole-segment
  tries; this can regress.
- **Flawlessly recited:** sticky whole-segment success milestone.
- **Reach:** consecutive correct pairs from the start of a run.

## Historical rationale

The Pi structure was decided in ADR 0004, and the shared learning and mnemonic
contracts in ADR 0005 and ADR 0006. Those records are archived under
`docs/archive/adr/` and are history, not current authority.
