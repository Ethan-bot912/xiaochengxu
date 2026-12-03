import { expect, test } from "bun:test";
import { CARD_BGS, createCardBgDeck, nextCardBg, type CardBgItem } from "./card-bgs";

test("背景池包含 30 张不同的插画", () => {
  expect(CARD_BGS).toHaveLength(30);
  expect(new Set(CARD_BGS.map(({ id }) => id)).size).toBe(30);
  expect(new Set(CARD_BGS.map(({ src }) => src)).size).toBe(30);
});

test("连续抽 30 次恰好用完一轮", () => {
  const round = Array.from({ length: 30 }, () => nextCardBg());
  expect(new Set(round)).toEqual(new Set(CARD_BGS));
});

test("连续 100 轮跨轮不重图，有其他位置可选时会换角", () => {
  const next = createCardBgDeck(CARD_BGS);
  let seed = 321;
  const rng = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  let previous: CardBgItem | undefined;

  for (let round = 0; round < 100; round++) {
    const remaining = new Set(CARD_BGS);
    for (let draw = 0; draw < 30; draw++) {
      const item = next(rng);
      if (draw === 0 && previous) expect(item.id).not.toBe(previous.id);
      const previousPlacement = previous?.placement;
      if (previousPlacement && [...remaining].some(({ placement }) => placement !== previousPlacement)) {
        expect(item.placement).not.toBe(previousPlacement);
      }
      expect(remaining.delete(item)).toBe(true);
      previous = item;
    }
    expect(remaining.size).toBe(0);
  }
});

test("跨轮洗牌抽到上一张时，即使同角也会换图", () => {
  const items = CARD_BGS.filter(({ placement }) => placement === "br").slice(0, 2);
  const next = createCardBgDeck(items);
  expect(next(() => 0.999)).toBe(items[0]!);
  expect(next()).toBe(items[1]!);
  expect(next(() => 0)).toBe(items[0]!);
});
