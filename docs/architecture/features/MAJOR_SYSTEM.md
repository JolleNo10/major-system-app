# Major System

## Agent loading

Before modifying this feature, read `src/features/major-system/AGENTS.md` and
this document. Stay in `src/features/major-system/` plus direct dependencies.
Load [CORE.md](../CORE.md) for shared scoring/UI/store changes,
[PERSISTENCE.md](../PERSISTENCE.md) for word/sound-key or attempt state, and
[SYSTEM.md](../SYSTEM.md) for barrel, provider, mode, or cross-feature changes.

## Purpose

Major System owns the digit-to-sound key, the editable `00`–`99` word mapping,
and drills that train encoding, decoding, sound recall, sequences, speed,
weakness, and due repetition. It supplies the word provider used by Pi, but
does not own Pi's sequencing or workflows.

## Entry points

- `index.ts` is the public boundary for drills, providers/hooks, `SoundKeyGrid`,
  shipped words, and the statistics and reset operations used by the app.
- `WordNumberDrill.tsx` is the shared configurable Encode/Decode engine.
- `WordsContext.tsx` and `SoundKeyContext.tsx` instantiate editable layered
  stores.
- Individual root `*Drill.tsx` files own distinct training modes.

## Ownership

- `words.csv`/`words.ts` — shipped fixed-width number-to-word content.
- `soundKey.csv`, `soundKeyCsv.ts`, `soundKey.ts` — shipped/editable digit sound
  rules and derived lookup structures.
- contexts and grids — effective shipped/saved/trial data and editing UI.
- `WordNumberDrill` plus thin Encode/Decode wrappers — word-number practice.
- Sequence, sound-key, reverse-sound-key, speed, weak-spots, and repetition
  files — their mode-specific orchestration.
- `itemStore.ts` owns `Direction` (`enc`/`dec`), encoding/decoding item
  identities, and records with SM-2 scheduling state,
  correct/wrong counts, rolling recall latencies, and hint counts.
- `majorStats.ts` records answers, updates item records and schedules, and owns
  aggregate per-number statistics, repetition eligibility, and queue order.
- `numberStats.ts` ranks weakness independently by direction.
- `HintButton`, `vowelSkeleton`, `RoundStatsPanel`, and `SoundKeyPanel` —
  Major-specific support UI/rules.

## Decision rules

- Major-specific word/sound semantics and drill policy stay here.
- Generic scoring, scheduling, matching, CSV, layered-record, answer-control,
  and storage mechanics belong in their existing `core/` owners.
- `WordNumberDrill` owns behavior shared only by Major Encode/Decode. Do not
  move it to core because other features consume the resulting word provider.
- Shipped word changes edit `words.csv`; shipped sound changes edit
  `soundKey.csv`. Browser persistence is user customization, not a way to
  rewrite bundled data.
- Cross-feature consumers use `useWords()`/the feature barrel and must not deep
  import contexts or data implementation.

## Dependencies

The feature uses `core/scoring`, `core/ui`, `core/storage`, `core/answerMatch`,
`core/wordsCsv`, and app settings for shared tolerance/focus. Pi depends on the
Major System public boundary; Major System does not depend on Pi.

## Persistence

- `major-word-saved` and `major-word-overrides` layer user content over shipped
  words.
- `major-soundkey-saved` and `major-soundkey-overrides` do the same for
  composite `<digit>:<field>` entries.
- Major System owns `major-item-data`. Item records and raw attempts use
  `enc:NN` and `dec:NN` identities defined by the feature. Core stores attempt
  evidence under these opaque keys. Resetting repetition schedules changes
  only the scheduling fields in `major-item-data`.
- Sequence, speed, and similar mode keys are feature-local preferences.

Load [PERSISTENCE.md](../PERSISTENCE.md) before schema, reset, migration, or
import/export changes.

## Public boundary

`@/features/major-system` exposes app modes, providers/hooks, `WORDS`, and the
reference grid required by current consumers. The app uses `getStats` and
`getDueCount` for totals and due counts, `rankByWeakness` for the Stats overlay,
and `clearSchedules` for the Reference overlay reset. `Direction` is exported
as a type for the app statistics overlay. Item records, persistence helpers,
and answer recording stay feature-internal.

## Invariants

- Number keys are fixed-width strings `00`–`99`.
- The effective word/sound mapping is shipped, then saved, then trial override.
- Sound-key storage uses composite keys; display strings are derived, not
  independently persisted.
- Encode/Decode answer recording applies shared SM-2 and records best-effort
  evidence through the shared raw-key attempt API.
- Major System owns word meaning/storage; consumers own how they sequence and
  assess those words in their domains.

## Source anchors

- `src/features/major-system/index.ts`
- `src/features/major-system/WordNumberDrill.tsx`
- `src/features/major-system/itemStore.ts`
- `src/features/major-system/majorStats.ts`
- `src/features/major-system/numberStats.ts`
- `src/features/major-system/WordsContext.tsx`
- `src/features/major-system/SoundKeyContext.tsx`
- `src/features/major-system/words.ts`
- `src/features/major-system/soundKey.ts`

## Historical rationale

Feature packaging was decided in ADR 0002, archived under `docs/archive/adr/`.
This document is authoritative.
