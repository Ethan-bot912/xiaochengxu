import { expect, test } from "bun:test";
import { clampSwipeOffset, exceededTapSlop, isHorizontalSwipe, settleSwipe } from "./SwipeRow";

test("横向位移超过 8px 且明显大于纵向位移才开始侧滑", () => {
  expect(isHorizontalSwipe(-8, 0)).toBe(false);
  expect(isHorizontalSwipe(-10, 8)).toBe(false);
  expect(isHorizontalSwipe(-11, 8)).toBe(true);
  expect(isHorizontalSwipe(11, -8)).toBe(true);
  expect(isHorizontalSwipe(-12, 21)).toBe(false);
});

test("侧滑偏移限制在 -76px 到 0px", () => {
  expect(clampSwipeOffset(-100)).toBe(-76);
  expect(clampSwipeOffset(-19)).toBe(-19);
  expect(clampSwipeOffset(19)).toBe(0);
});

test("左滑超过 32px 展开，已展开时向右滑过 32px 收起", () => {
  expect(settleSwipe(false, -32)).toBe(false);
  expect(settleSwipe(false, -33)).toBe(true);
  expect(settleSwipe(false, 50)).toBe(false);
  expect(settleSwipe(true, -50)).toBe(true);
  expect(settleSwipe(true, 32)).toBe(true);
  expect(settleSwipe(true, 33)).toBe(false);
});

test("轻触和 6px 内的抖动仍能点击，超过 6px 的直线或斜向移动会拦截", () => {
  expect(exceededTapSlop(0, 0)).toBe(false);
  expect(exceededTapSlop(-6, 0)).toBe(false);
  expect(exceededTapSlop(3, 4)).toBe(false);
  expect(exceededTapSlop(7, 0)).toBe(true);
  expect(exceededTapSlop(0, 7)).toBe(true);
  expect(exceededTapSlop(5, -5)).toBe(true);
});
