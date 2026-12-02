import { expect, spyOn, test } from "bun:test";
import { CAT_LINES, nextCatLine, type CatId } from "./cat-lines";

const cats = Object.keys(CAT_LINES) as CatId[];

test("六只猫各有 30 句短台词，保留原话且全局去重", () => {
  const original = [
    "我帮你看着卡片。", "这颗分你一半。", "我等着晚饭呢。",
    "带我去逛逛？", "陪我慢慢走呀。", "跳完也伸个懒腰。",
  ] as const;
  expect(cats).toHaveLength(6);
  for (const [index, cat] of cats.entries()) {
    expect(CAT_LINES[cat]).toHaveLength(30);
    expect(CAT_LINES[cat]).toContain(original[index]!);
  }
  const all = cats.flatMap((cat) => [...CAT_LINES[cat]]);
  expect(new Set(all).size).toBe(180);
  for (const line of all) {
    expect([...line].length).toBeGreaterThanOrEqual(6);
    expect([...line].length).toBeLessThanOrEqual(18);
  }
});

test("各猫独立走完两轮，第二轮重抽到上一轮末句时会调整", () => {
  let calls = 0;
  // 第一轮按原序播放；第二轮为第一只猫把末句选到排头。
  const firstRoundCalls = cats.length * 29;
  const random = spyOn(Math, "random").mockImplementation(() => calls++ === firstRoundCalls ? 0 : 0.999);
  try {
    const interleaved = Array.from({ length: 60 }, () => cats.map(nextCatLine));
    for (const [index, cat] of cats.entries()) {
      const lines = interleaved.map((clicks) => clicks[index]!);
      expect(lines.slice(0, 30)).toEqual([...CAT_LINES[cat]]);
      expect(new Set(lines.slice(30))).toEqual(new Set(CAT_LINES[cat]));
      expect(lines[30]).not.toBe(lines[29]);
    }
    expect(calls).toBe(2 * firstRoundCalls + 1);
  } finally {
    random.mockRestore();
  }
});
