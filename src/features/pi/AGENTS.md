# Pi task bootstrap

## Required context — load before inspecting implementation

Before inspecting or modifying implementation files in this feature, you MUST
read `docs/architecture/features/PI.md`.

- Load `docs/architecture/CORE.md` only for shared learning, mnemonic, scoring,
  storage, or UI behavior.
- Load `docs/architecture/PERSISTENCE.md` for keys, IndexedDB, migration/reset,
  stories, or backup/import/export.
- Load `docs/architecture/SYSTEM.md` for public exports, Major System or app
  integration, ownership, or cross-feature work.

`docs/archive/` is frozen history, not normal task context.

## Scope and starting points

Normally remain inside `src/features/pi/` plus direct contracts. Do not inspect
Cards for examples.

Start with `index.ts`, `PiDrill.tsx`, and the requested workflow directory:
`memo/`, `recite/`, `maintain/`, or `shared/`. Inspect app settings/layout,
Major System words, or core scoring/storage only when the task touches that
contract.

## Validation

Follow the progressive verification policy in the root `AGENTS.md`.

- Feature root: `src/features/pi/`.
- During implementation, prefer the relevant workflow subdirectory:
  `memo/`, `recite/`, `maintain/`, or `shared/`.
- Near feature completion for substantial work, run:

```text
npx vitest run src/features/pi
npm run typecheck
```

Do not repeatedly run global typecheck or a production `vite build` for normal
feature changes. Use the equivalent scoped Docker command from the root policy
when Node/npm are unavailable; widen to the full repository only at an
integration boundary.

## Known traps

- Segments are zero-based; pair positions/anchors and displayed digits are
  one-based. A segment is always 10 pairs/20 digits.
- Segment tries and maintenance rescheduling apply to every complete segment
  covered by a contiguous run, including complete interior segments in a
  non-aligned run. Direct flawless-run milestone calculation and historical
  perfect-session recovery require a segment-aligned start. `PiReciteFull`
  also backfills sticky milestones from learned segment status.
- Anchor runs are isolated from normal Pi attempts, sessions, and progress.
- `PiNumberQuiz` completion is guarded against double recording.
- IndexedDB has one connection/version owner; story adapters reuse it.
- Story object URLs must be revoked; authored write errors remain visible.
- Async segment status hooks use an empty array as the loading state.
