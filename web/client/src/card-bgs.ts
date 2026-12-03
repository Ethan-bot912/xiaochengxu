import picnic from "./assets/card-bg-picnic.webp";
import bwCat from "./assets/card-bg-bwcat.webp";
import readingGirl from "./assets/card-bg-reading-girl.webp";
import readingOranges from "./assets/card-bg-reading-oranges.webp";
import seaBalcony from "./assets/card-bg-sea-balcony.webp";
import seaCat from "./assets/card-bg-sea-cat.webp";
import catPartner from "./assets/cat-partner.webp";
import catNap from "./assets/cat-nap.webp";
import catPeek from "./assets/cat-peek.webp";
import catStretch from "./assets/cat-stretch.webp";
import catOrange from "./assets/cat-orange.webp";
import catWalk from "./assets/cat-walk.webp";
import boxCat from "./assets/box-cat.webp";
import box from "./assets/box.webp";
import girlCatOrange from "./assets/girl-cat-orange.webp";
import girlMap from "./assets/girl-map.webp";
import tlEnv from "./assets/tl-env.webp";
import tlHero from "./assets/tl-hero.webp";
import tlEmpty from "./assets/tl-empty.webp";
import sunHills from "./assets/card-bg-sun-hills.webp";
import orangeBloom from "./assets/card-bg-orange-bloom.webp";
import warmTea from "./assets/card-bg-warm-tea.webp";
import croissant from "./assets/card-bg-croissant.webp";
import calicoCat from "./assets/card-bg-calico-cat.webp";
import cakePlate from "./assets/card-bg-cake-plate.webp";
import sunbeamCat from "./assets/card-bg-sunbeam-cat.webp";
import butterflyCat from "./assets/card-bg-butterfly-cat.webp";
import orangeBranch from "./assets/card-bg-orange-branch.webp";
import cloverBook from "./assets/card-bg-clover-book.webp";
import paperBoat from "./assets/card-bg-paper-boat.webp";

export type CardBgPlacement = "tr" | "br" | "bl";

export interface CardBgItem {
  id: string;
  src: string;
  placement: CardBgPlacement;
}

export const CARD_BGS: readonly CardBgItem[] = [
  { id: "picnic", src: picnic, placement: "bl" },
  { id: "bwcat", src: bwCat, placement: "br" },
  { id: "reading-girl", src: readingGirl, placement: "tr" },
  { id: "reading-oranges", src: readingOranges, placement: "bl" },
  { id: "sea-balcony", src: seaBalcony, placement: "br" },
  { id: "sea-cat", src: seaCat, placement: "bl" },
  { id: "cat-partner", src: catPartner, placement: "tr" },
  { id: "cat-nap", src: catNap, placement: "br" },
  { id: "cat-peek", src: catPeek, placement: "tr" },
  { id: "cat-stretch", src: catStretch, placement: "bl" },
  { id: "cat-orange", src: catOrange, placement: "br" },
  { id: "cat-walk", src: catWalk, placement: "bl" },
  { id: "box-cat", src: boxCat, placement: "bl" },
  { id: "box", src: box, placement: "br" },
  { id: "girl-cat-orange", src: girlCatOrange, placement: "br" },
  { id: "girl-map", src: girlMap, placement: "tr" },
  { id: "tl-env", src: tlEnv, placement: "tr" },
  { id: "tl-hero", src: tlHero, placement: "tr" },
  { id: "tl-empty", src: tlEmpty, placement: "bl" },
  { id: "sun-hills", src: sunHills, placement: "bl" },
  { id: "orange-bloom", src: orangeBloom, placement: "tr" },
  { id: "warm-tea", src: warmTea, placement: "br" },
  { id: "croissant", src: croissant, placement: "bl" },
  { id: "calico-cat", src: calicoCat, placement: "br" },
  { id: "cake-plate", src: cakePlate, placement: "br" },
  { id: "sunbeam-cat", src: sunbeamCat, placement: "bl" },
  { id: "butterfly-cat", src: butterflyCat, placement: "tr" },
  { id: "orange-branch", src: orangeBranch, placement: "tr" },
  { id: "clover-book", src: cloverBook, placement: "br" },
  { id: "paper-boat", src: paperBoat, placement: "tr" },
];

export function createCardBgDeck(items: readonly CardBgItem[]) {
  let queue: CardBgItem[] = [];
  let cursor = 0;
  let previous: CardBgItem | undefined;

  return (rng: () => number = Math.random): CardBgItem => {
    if (cursor === queue.length) {
      queue = [...items];
      cursor = 0;
      for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [queue[i], queue[j]] = [queue[j]!, queue[i]!];
      }
      if (queue.length > 1 && queue[0]!.id === previous?.id) {
        const j = 1 + Math.floor(rng() * (queue.length - 1));
        [queue[0], queue[j]] = [queue[j]!, queue[0]!];
      }
    }

    if (queue[cursor]!.placement === previous?.placement) {
      const j = queue.findIndex((item, index) => index > cursor && item.placement !== previous?.placement);
      if (j !== -1) [queue[cursor], queue[j]] = [queue[j]!, queue[cursor]!];
    }
    previous = queue[cursor++]!;
    return previous;
  };
}

export const nextCardBg = createCardBgDeck(CARD_BGS);
