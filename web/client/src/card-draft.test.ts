import { expect, test } from "bun:test";
import { canAutoCloseCard, needsRedrawConfirmation } from "./card-draft";

test("跨日抽新卡前确认未保存的标签和打开的自定义编辑器", () => {
  const previous = "2026-12-01";
  const today = "2026-12-02";
  expect(needsRedrawConfirmation(previous, today, true, null)).toBe(true);
  expect(needsRedrawConfirmation(previous, today, false, "夜里散步")).toBe(true);
  expect(needsRedrawConfirmation(previous, today, false, "")).toBe(true);
  expect(needsRedrawConfirmation(previous, today, false, null)).toBe(false);
  expect(needsRedrawConfirmation(today, today, true, "夜里散步")).toBe(false);
  expect(needsRedrawConfirmation(undefined, today, false, null)).toBe(false);
});

test("删卡后重播的未保存标签不会被 20 秒自动收起", () => {
  expect(canAutoCloseCard(false, true, null)).toBe(false);
  expect(canAutoCloseCard(false, false, "夜里散步")).toBe(false);
  expect(canAutoCloseCard(false, false, "")).toBe(false);
  expect(canAutoCloseCard(false, false, null)).toBe(true);
  expect(canAutoCloseCard(true, true, null)).toBe(true);
  expect(canAutoCloseCard(true, true, "夜里散步")).toBe(false);
});
