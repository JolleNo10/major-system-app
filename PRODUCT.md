# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Memory enthusiasts broadly — anyone learning or practicing mnemonic systems (Major System, Pi memorization, card memorization), from casual learners to competitive memory athletes. No single audience gating; the tool is openly useful to anyone who wants structured mnemonic training.

## Product Purpose

Mnemonics is an all-in-one mnemonic training suite. It covers the Major System
(mapping 2-digit numbers 00–99 to phonetic keywords), Pi digit memorization,
and Themed and PAO playing-card association drills in a single installable
app that needs no account, no server, and no internet connection after install.

Success means a user can sit down, drill their weak spots, track their progress over time, and walk away faster and more accurate than before.

## Positioning

The meaningful difference is breadth without complexity: Major System encoding
and decoding, Pi memorization and recitation, and Themed and PAO card practice
are available in one app. The features share scoring, storage, and UI
mechanisms where useful while owning their distinct learning semantics and
workflows.

## Operating Context

- Short focused training sessions (mobile or desktop); users may drill during commutes or downtime
- Installed as a PWA; expected to launch and work immediately with no connectivity
- A user builds a personal word list for the Major System over time (3-layer customization: shipped defaults → saved → trial overrides); their word choices are part of their long-term memory practice
- Stats and spaced-repetition history persist locally and inform every future session

## Capabilities and Constraints

**Core capabilities:**
- Major System: bidirectional drilling (encode number→word, decode word→number), sound-key reference, weak-spot targeting, SM-2 repetition queue, speed rounds, sequences
- Pi: Memo, Full/Anchors Recite, due-driven Maintain, per-position accuracy,
  run history, and per-segment stories
- Cards: Themed Deck with an independent word list; PAO Encode/Decode/Deck
  Memo
- Answer modes: multiple-choice and typing input (with adaptive typing-speed compensation)
- Word list is user-editable with import/export (same CSV format as shipped defaults)

**Hard constraints:**
- No backend. Learning workflows require no network connection; optional PWA
  update checks are separate from training. All state lives in the browser
  (localStorage + IndexedDB).
- Always dark — zinc-950 base, violet-600 accent. No light mode, ever.
- Learning workflows must work fully after install with no connectivity. Optional
  PWA update checks are separate from training functionality.
- Host Node/npm is preferred for development and verification; Docker Compose
  is the supported fallback.

**Undecided:** No accessibility standard has been formally adopted; no mobile-first constraint was confirmed (desktop and mobile are treated equally).

## Brand Commitments

- **Name:** Mnemonics (product name); "Major System" is the underlying mnemonic technique, not the product name.
- **Visual tone:** always dark; violet accent. This is a permanent commitment, not a preference.

## Evidence on Hand

- Working implementation in the repository: Major System drills, shared scoring,
  storage, and UI mechanisms, plus feature-owned Pi workflows and Themed and
  PAO card practice with distinct learning semantics.
- `src/features/major-system/words.csv`: 100 shipped keyword defaults (00–99).
- `src/features/cards/themed/cardWords.csv`: 52 themed card-association defaults.
- No marketing copy, testimonials, case studies, or external brand assets exist.

## Product Principles

1. **Drill what matters.** Weak-spot targeting and SM-2 scheduling mean training time concentrates on items that need it — not items the user already knows.
2. **One suite, full system.** Major System, Pi, Themed Cards, and PAO Cards
   in one place, sharing scoring, storage, and UI mechanisms where useful
   while keeping their learning semantics and workflows feature-owned.
3. **Own your data.** Fully offline, no account, no telemetry. The user's word list and history are theirs alone.
4. **Minimal friction.** Sensible defaults and direct entry into a drill — no configuration gate between intent and practice.
5. **Durable, not trendy.** The interface recedes; the memorization work is the experience.
