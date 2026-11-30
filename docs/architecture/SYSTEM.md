# System architecture

## Agent loading

This file is the architecture entry point and context router. Load only the
next document required by the task:

| Change area | Load next |
| --- | --- |
| Shared behavior or `src/core/` placement | [CORE.md](CORE.md) |
| Persisted state, schemas, migrations, backup/import/export | [PERSISTENCE.md](PERSISTENCE.md) |
| Pi | [features/PI.md](features/PI.md) |
| Major System | [features/MAJOR_SYSTEM.md](features/MAJOR_SYSTEM.md) |
| Cards, Themed Cards, or PAO | [features/CARDS.md](features/CARDS.md) |
| A global rule itself | [INVARIANTS.md](INVARIANTS.md) |

Do not load every linked document. A feature-local change normally needs only
that feature document and relevant source.

This layer is the only current-state authority. `docs/archive/` holds retired
decision records and delivery specs; it is frozen history, excluded from
default search, and is never loaded during normal work. See `AGENTS.md` for
the working agreement and `INVARIANTS.md` for the global rules.

## Runtime model

Mnemonics is a client-only React 19 and TypeScript single-page application
built by Vite. There is no backend or router. Browser localStorage and
IndexedDB hold user state. Bundled TypeScript and CSV files supply reference
content. `src/app/main.tsx` mounts providers and `src/app/App.tsx` selects a mode
from `src/app/modes.tsx`.

## Top-level ownership

- `src/app/` owns composition, global settings, page layout, overlays, the
  mode registry, and application-wide backup orchestration and presentation.
  The registry defines drill identities and derives `DrillMode`
  and `Mode`; a separate handwritten mode union is rejected because it would
  duplicate the source and could drift.
- `src/core/` owns neutral IndexedDB infrastructure, shared scoring algorithms,
  opaque attempt evidence, localStorage helpers, CSV support, and reusable UI.
  `src/core/indexedDb.ts` owns the shared database connection
  and schema version.
- `src/features/` owns product-domain data, rules, workflows, and feature-local
  persistence adapters, including learning records, statistics, eligibility,
  and answer-recording orchestration.

The shared `WordListGrid` receives optional caller-owned accuracy counts.
The app's Major System reference overlay supplies Major System statistics.
Themed Cards uses the same grid without accuracy data.

`src/app/backup/ApplicationStartup.tsx` checks for a pending restore before
rendering the logical compatibility gate. Restore startup blocks normal
composition and mounts no settings or feature providers; interruption leaves
the marker set so a backup can be selected and retried. Successful restore
reloads into the ordinary compatibility gate.

`src/app/dataMigrations/` owns the single application-wide logical compatibility
gate and its ordered migration registry. The gate automatically runs pending
registered migrations at startup. Normal providers and feature composition
mount only after the logical model is current and every required marker write
has succeeded. Failures block startup until the user explicitly retries.
Newer logical data blocks startup and is never downgraded. Ordinary attempt
persistence bootstrap runs from `App` after compatibility is established. The
logical marker is independent of the IndexedDB schema version.

Manual confirmation added friction without offering a meaningful choice for a
required startup operation. Removing logical versioning was rejected because
future cross-feature conversions and downgrade protection require one
compatibility boundary. Per-feature gates and version flags were rejected
because they duplicate orchestration, allow mixed logical models in one running
app, and repeat compatibility work during ordinary feature entry. Registry
entries may call converters through feature root barrels. The owning features
retain conversion semantics. See [PERSISTENCE.md](PERSISTENCE.md) for the
marker and bootstrap contracts.

`PageLayout` provides a fixed-center layout with optional side rails. The center
remains 42rem / 672px at `xl+`, with symmetric `minmax(0,18rem)` side gutters,
and the existing responsive breakpoint and narrow-screen drawers. Registered
header chrome sits above the rail row. Feature views publish header and rails
through `useLayoutHeader` and `useRails`; publishers clear their slots on
unmount. The standard layout is the only supported presentation. Expanded-center
was removed because no active workflow published it; retaining its presentation
state and API would add an unsupported application contract. Widening the
standard center was rejected because its fixed width preserves cross-mode
alignment and reading density.

The layout slot context separates read access (used by `PageLayout`) from the
stable write channel used by `useRails` and `useLayoutHeader`, so publishing a
slot cannot re-render the publishing component. Publishers still pass stable
dependency values to avoid unnecessary re-registration; provider-boundary tests
cover accidental dependency recreation and real feature transitions.

Core contains shared mechanisms rather than product-specific identities. Card
identity/rank primitives and rank selection belong to `cards/shared/` because
their only remaining consumers are Cards; Major System encoding/decoding
`Direction` belongs to the Major System item store. Keeping those identities in
core was rejected because no non-owning feature needs them.

App settings retain their existing persistence boundary. Pi exposes only
`PI_DIGIT_COUNT` and `DIGITS_PER_SEGMENT` for settings presentation; exposing its
full dataset to the app is rejected because the overlay needs geometry only.

Unless a diagram says otherwise, an arrow means the source depends on or uses
the target. The primary dependency direction is:

```mermaid
flowchart LR
    App["app/"] --> Core["core/"]
    App --> Features["features/"]
    Features --> Core
```

`core/` must not import `app/` or feature modules. Several features currently
consume narrow app-owned integration contracts: `SettingsContext`,
`PageLayoutContext`, and `Overlay`. Treat these as explicit exceptions to the
primary direction. Do not add another feature-to-app edge without reviewing
the ownership boundary here and in the affected feature document.

## PWA update ownership

The app coordinator in `src/app/settings/usePwaUpdate.ts` owns update and restart
authorization. Normal settings and newer-data startup recovery use the same
page-lifetime coordinator. Startup recovery allows manual checks only, and the
gate offers no update controls during migration execution or retry. An
application restart goes through the normal compatibility gate. Workbox
generates the service worker and precaches offline assets.
Worker activation and the running application build have separate lifecycles.
Background discovery or activation alone grants no reload authorization. An
unsolicited replacement keeps the app running and requires a manual restart
through the update action.

The coordinator grants synchronous, mutually exclusive ownership to bounded
update operations. When applying an update, the coordinator waits for the
intended replacement to activate and take control if the page was controlled.
A manual restart can also use an already active replacement. Ownership persists
after a reload request until navigation. Unbounded
callback-based reload authorization was rejected because a later background
event could inherit permission from a completed or timed-out check and interrupt
learning.

The same coordinator grants a synchronous exclusive data-operation reservation
for application-wide backup collection and restore writes. Reservation fails
while an update or authorized reload owns the coordinator; manual and
automatic update operations are held while reserved. An automatic startup check whose registration completes
during a reserved data operation is deferred until release. The reservation is released after
backup or restore success or failure, while unsolicited controller changes continue
to be observed.
This keeps backup and PWA update/restart operations mutually exclusive without a
second coordinator.

## Feature inventory and public boundaries

| Feature | Responsibility | Public boundary |
| --- | --- | --- |
| `major-system/` | Sound-key and 00–99 word training, item schedules, and statistics | `@/features/major-system` |
| `pi/` | Memo, Recite, Anchors, and Maintain workflows for Pi | `@/features/pi` |
| `cards/` | Themed and PAO card systems, including card identities and rank selection | `@/features/cards` |

External consumers import a feature through its barrel. Internal code imports
directly from the owning module. Keep barrels small and add exports only for a
demonstrated cross-feature or app consumer.

## Intentional cross-feature dependencies

- `pi/` uses `useWords()` from the Major System public boundary.
- `cards/pao/` can seed PAO Person values from `cards/themed/`; this is an
  internal edge inside the Cards feature.

No other cross-feature dependency is implied. A task crossing a feature
boundary should load only the documents for the affected features.

## Decision and escalation rules

- Feature-local UI or behavior stays in the feature unless it changes a shared
  contract.
- A proposed generic abstraction requires [CORE.md](CORE.md) and at least one
  concrete cross-feature consumer or an explicit architectural reason.
- Any persistence, schema, migration, reset, import, or export change requires
  [PERSISTENCE.md](PERSISTENCE.md).
- Changing app/core/feature ownership, a feature barrel, an app integration
  seam, or a cross-feature edge requires this file plus affected feature docs.
- Changing a documented invariant requires [INVARIANTS.md](INVARIANTS.md).
- If current source contradicts these documents, inspect the smallest relevant
  implementation slice and correct the document. Do not reconstruct
  architecture from archived records or by scanning sibling features.

## Source anchors

- `src/app/main.tsx`
- `src/app/App.tsx`
- `src/app/modes.tsx`
- `src/features/cards/shared/cards.ts`
- `src/features/cards/shared/RankRangeSelector.tsx`
- `src/core/indexedDb.ts`
- `src/core/scoring/attemptStore.ts`
- `src/core/ui/WordListGrid.tsx`
- `src/features/*/index.ts`

## Historical rationale

The package-by-feature and composition boundaries were decided in ADR 0001 and
ADR 0002; the documentation and context-loading model in ADR 0012, ADR 0021,
and ADR 0034. Those records are archived under `docs/archive/adr/` and are
history, not current authority. Read one only to understand how a rule came
about, never to establish what is true now.
