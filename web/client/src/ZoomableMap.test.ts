import { expect, test } from "bun:test";
import { clampMapView, zoomMapView } from "./ZoomableMap";

const bounds = { width: 360, height: 240 };
const home = { scale: 1, x: 0, y: 0 };

test("捏合中心移动时，中心下的地图点跟着双指移动", () => {
  const start = { x: 150, y: 120 };
  const end = { x: 172, y: 103 };
  const view = zoomMapView(home, 2, start, end, bounds);
  expect(view).toEqual({ scale: 2, x: -128, y: -137 });
  expect({ x: start.x * view.scale + view.x, y: start.y * view.scale + view.y }).toEqual(end);
});

test("缩放范围为 1 到 3.5，原倍数缩小后回归原点", () => {
  const point = { x: 80, y: 50 };
  const zoomed = zoomMapView(home, 5, point, point, bounds);
  expect(zoomed.scale).toBe(3.5);
  expect(zoomMapView(zoomed, 0.7, point, point, bounds)).toEqual(home);
});

test("拖拽被限制在画布边界", () => {
  expect(clampMapView({ scale: 2.5, x: 45, y: -500 }, bounds))
    .toEqual({ scale: 2.5, x: 0, y: -360 });
});
