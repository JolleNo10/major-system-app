// Required architecture before modification:
// docs/architecture/features/CARDS.md
//
// Public interface of the cards feature. External code (app/ and other
// features) imports from '@/features/cards'; everything else in this folder
// is internal. Keep this surface small.
//
// Internally split into shared/ (Themed single-value workflow and common card
// selection, deck, and Deck Memo history/presentation), themed/ (Themed data),
// and pao/ (PAO data and independent learning/triple workflow).

export { CardWordsProvider, useCardWords } from '@/features/cards/themed/CardWordsContext'
export { ThemedCardsDrill } from '@/features/cards/themed/ThemedCardsDrill'
export { PaoCardsProvider } from '@/features/cards/pao/PaoCardsContext'
export { PaoCardsDrill } from '@/features/cards/pao/PaoCardsDrill'
