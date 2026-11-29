# Cards

## Agent loading

Before modifying Cards, read `src/features/cards/AGENTS.md` and this document.
Start in the owning flavor directory. Load [CORE.md](../CORE.md) for shared card,
round, UI, or layered-store changes; [PERSISTENCE.md](../PERSISTENCE.md) for
editable lists/history/migrations; and [SYSTEM.md](../SYSTEM.md) for the barrel,
app modes.

## Purpose

Cards contains two related card-memory applications: Themed Cards owns one
editable word/person per card, and PAO owns Person/Action/Object triples and
three-card imagery. They share generic card/deck practice mechanics where
their data shapes allow it.

## Entry points

- `index.ts` is the public boundary for app drills and provider composition.
- `themed/ThemedCardsDrill.tsx` and `pao/PaoCardsDrill.tsx` are flavor entries.
- `shared/CardsDrill.tsx` owns the single-value Card-to-Word workflow.
- `shared/DeckMemoDrill.tsx` is the single-value deck memorization workflow;
  `pao/PaoDeckMemoDrill.tsx` owns the structurally different PAO workflow.

## Ownership

- `shared/` — Themed-specific single-value workflow mechanics plus shared card
  selection, parsing, deck construction, and Deck Memo history/presentation.
  Themed and PAO share identical Cards-domain utilities and Deck Memo
  history/presentation, while retaining independent learning controllers and
  persisted histories. A single configurable Deck Memo engine was rejected
  because individual-card and PAO triple study have distinct progression,
  answer, and presentation semantics; combining them would add flavor
  conditionals and couple their workflows unnecessarily.
- `themed/` — themed shipped data, layered editable provider, editor overlay,
  and Themed wrapper.
- `pao/` — PAO data/parser/provider/editor, Encode/Decode learning and triple
  progression, role presentation, and its independent Deck Memo controller.
- `shared/cards.ts` — stable 52-card identity/rank/suit primitives, including
  numbering and rank-index mapping. `shared/RankRangeSelector.tsx` owns the
  inclusive two-click rank-range UI and reset action.

## Decision rules

- Put behavior in `shared/` when it is reusable across Cards flavors without
  flavor conditionals, or when a shared engine keeps a flavor wrapper thin.
- Themed data/editor/persistence stay in `themed/`.
- PAO remains separate where its three-field/multi-cue/triple data shape does
  not fit `CardsDrill` or `DeckMemoDrill`; do not force it into the single-value
  engine.
- PAO may seed Person fields from Themed effective values, but seeding writes
  only PAO state and never mutates the Themed list.
- Shared scheduling, answer UI, overlays, and layered-record mechanics stay
  with their existing core/app owners. Card identity and rank selection remain
  Cards-owned because their remaining consumers are all within Cards; promoting
  them to core was rejected because there is no non-Cards consumer.

## Dependencies

Unless stated otherwise, arrows mean dependency:

```mermaid
flowchart TD
    Themed["themed/"] --> Shared
    PAO["pao/"] --> Shared
    Shared --> CardPrimitives["shared/cards.ts and RankRangeSelector"]
    PAO --> Themed
```

The `PAO --> Themed` edge is limited to user-triggered Person seeding.

## Persistence

- Themed uses `major-cardword-saved`/`major-cardword-overrides` over
  `cardWords.csv`.
- PAO uses `major-pao-saved`/`major-pao-overrides` over `paoCards.csv`, plus
  PAO-specific drill, suit, range, decode-field, deck-count, and history keys.
- Themed deck-memo state uses the storage prefix or history key provided by its
  wrapper. Themed and PAO session behavior must not silently enter global Major
  stats.

Load [PERSISTENCE.md](../PERSISTENCE.md) before changing keys, migration,
reset, or import/export behavior.

## Public boundary

Outside code imports `ThemedCardsDrill`, `PaoCardsDrill`, and the providers
needed by app composition from `@/features/cards`. `useCardWords`, card
primitives, and `RankRangeSelector` remain internal; `useCardWords` consumers
are inside Cards. Flavor stores,
parsers, role helpers, and drill engines remain internal.

## Invariants

- Card identity/rank/suit and rank selection come from `shared/cards.ts` and
  `shared/RankRangeSelector.tsx`; flavor content does not redefine the deck.
- Themed and PAO editable stores are independent.
- PAO fields use composite `<NN>:person|action|object` keys and consistent role
  semantics/presentation.
- PAO Decode builds selected fields as distinct-card subquestions and advances
  only after all are answered.
- PAO Deck Memo preserves partial final triples.
- External consumers use the Cards barrel; internal flavor code imports its
  direct owner.

## Source anchors

- `src/features/cards/index.ts`
- `src/features/cards/shared/CardsDrill.tsx`
- `src/features/cards/shared/DeckMemoDrill.tsx`
- `src/features/cards/shared/cards.ts`
- `src/features/cards/shared/RankRangeSelector.tsx`
- `src/features/cards/shared/cardSelection.ts`
- `src/features/cards/shared/deck.ts`
- `src/features/cards/shared/deckMemoHistory.ts`
- `src/features/cards/shared/useDeckMemoHistory.ts`
- `src/features/cards/shared/CardFace.tsx`
- `src/features/cards/shared/CardSuitSelector.tsx`
- `src/features/cards/shared/DeckMemoResult.tsx`
- `src/features/cards/themed/CardWordsContext.tsx`
- `src/features/cards/pao/PaoCardsDrill.tsx`
- `src/features/cards/pao/PaoDeckMemoDrill.tsx`
- `src/features/cards/pao/PaoCardsContext.tsx`
- `src/features/cards/pao/triples.ts`

## Historical rationale

Cards packaging and PAO ownership were decided in ADR 0002 and ADR 0003,
archived under `docs/archive/adr/`. This document is authoritative.
