import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";

type Point = { x: number; y: number };
type Bounds = { width: number; height: number };
type MapView = Point & { scale: number };
type Gesture =
  | { kind: "single"; id: number; start: Point; view: MapView }
  | { kind: "pinch"; ids: [number, number]; center: Point; distance: number; view: MapView };

const HOME_VIEW = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 3.5;
const ZOOM_THRESHOLD = 1.02;
const DRAG_THRESHOLD = 6;

export function clampMapView(view: MapView, { width, height }: Bounds): MapView {
  return {
    scale: view.scale,
    x: Math.min(0, Math.max(view.x, width * (1 - view.scale))),
    y: Math.min(0, Math.max(view.y, height * (1 - view.scale))),
  };
}

export function zoomMapView(view: MapView, requestedScale: number, from: Point, to: Point, bounds: Bounds): MapView {
  const scale = Math.min(MAX_SCALE, Math.max(1, requestedScale));
  const ratio = scale / view.scale;
  return clampMapView({ scale, x: to.x - (from.x - view.x) * ratio, y: to.y - (from.y - view.y) * ratio }, bounds);
}

function pointInMap(rect: DOMRect, { clientX, clientY }: Pick<Touch, "clientX" | "clientY">): Point {
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function measurePinch(a: Touch, b: Touch, rect: DOMRect) {
  const first = pointInMap(rect, a);
  const second = pointInMap(rect, b);
  return {
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.hypot(second.x - first.x, second.y - first.y),
  };
}

export function ZoomableMap({ className, province, children }: {
  className: string;
  province?: string;
  children: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const currentView = useRef<MapView>(HOME_VIEW);
  const [view, setView] = useState<MapView>(HOME_VIEW);
  const [animate, setAnimate] = useState(false);
  const lastTap = useRef<{ at: number; point: Point } | null>(null);
  const suppressClickUntil = useRef(0);

  const update = useCallback((next: MapView) => {
    currentView.current = next;
    setView(next);
  }, []);

  useEffect(() => {
    const node = viewport.current!;
    let gesture: Gesture | null = null;
    let consumed = false;
    let dragged = false;
    const mapTouches = (event: TouchEvent) =>
      Array.from(event.touches).filter((touch) => node.contains(touch.target as Node));
    const startGesture = (touches: Touch[], rect: DOMRect) => {
      const [a, b] = touches;
      if (a && b) {
        const { center, distance } = measurePinch(a, b, rect);
        gesture = { kind: "pinch", ids: [a.identifier, b.identifier], center, distance: Math.max(1, distance), view: currentView.current };
        consumed = true;
        lastTap.current = null;
      } else {
        gesture = a ? { kind: "single", id: a.identifier, start: pointInMap(rect, a), view: currentView.current } : null;
        dragged = false;
      }
    };
    const start = (event: TouchEvent) => {
      const touches = mapTouches(event);
      if (!gesture) {
        consumed = false;
        suppressClickUntil.current = 0;
        setAnimate(false);
      }
      if (gesture?.kind !== "pinch") startGesture(touches, node.getBoundingClientRect());
      // At 1× the first finger can scroll; claim the gesture when the second arrives.
      if (touches.length >= 2 && event.cancelable) event.preventDefault();
    };
    const move = (event: TouchEvent) => {
      const rect = node.getBoundingClientRect();
      const touches = mapTouches(event);
      if (gesture?.kind === "pinch") {
        const [first, second] = gesture.ids;
        const a = touches.find((touch) => touch.identifier === first);
        const b = touches.find((touch) => touch.identifier === second);
        if (!a || !b) return;
        if (event.cancelable) event.preventDefault();
        const { center, distance } = measurePinch(a, b, rect);
        update(zoomMapView(gesture.view, gesture.view.scale * distance / gesture.distance, gesture.center, center, rect));
      } else if (gesture?.kind === "single") {
        const id = gesture.id;
        const touch = touches.find((item) => item.identifier === id);
        if (!touch) return;
        const point = pointInMap(rect, touch);
        const dx = point.x - gesture.start.x;
        const dy = point.y - gesture.start.y;
        if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
          dragged = true;
          consumed = true;
          lastTap.current = null;
        }
        if (gesture.view.scale <= ZOOM_THRESHOLD || !dragged) return;
        if (event.cancelable) event.preventDefault();
        update(clampMapView({ scale: gesture.view.scale, x: gesture.view.x + dx, y: gesture.view.y + dy }, rect));
      }
    };
    const end = (event: TouchEvent) => {
      const touches = event.type === "touchcancel" ? [] : mapTouches(event);
      const active = touches.map((touch) => touch.identifier);
      if (gesture?.kind === "pinch" && gesture.ids.every((id) => active.includes(id))) return;
      startGesture(touches, node.getBoundingClientRect());
      if (touches.length) return;
      if (consumed) {
        suppressClickUntil.current = performance.now() + 500;
        if (event.cancelable) event.preventDefault();
      }
      if (currentView.current.scale <= ZOOM_THRESHOLD) update(HOME_VIEW);
    };
    const resize = new ResizeObserver(() => update(clampMapView(currentView.current, node.getBoundingClientRect())));
    resize.observe(node);
    node.addEventListener("touchstart", start, { passive: false });
    node.addEventListener("touchmove", move, { passive: false });
    node.addEventListener("touchend", end, { passive: false });
    node.addEventListener("touchcancel", end);
    return () => {
      resize.disconnect();
      node.removeEventListener("touchstart", start);
      node.removeEventListener("touchmove", move);
      node.removeEventListener("touchend", end);
      node.removeEventListener("touchcancel", end);
    };
  }, [update]);

  const reset = () => {
    lastTap.current = null;
    setAnimate(true);
    update(HOME_VIEW);
  };

  const click = (event: MouseEvent<HTMLDivElement>) => {
    if (event.detail !== 0 && performance.now() < suppressClickUntil.current) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if ((event.target as Element).closest("button")) {
      lastTap.current = null;
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const point = pointInMap(rect, event);
    const at = performance.now();
    const previous = lastTap.current;
    if (!previous || at - previous.at > 330 || Math.hypot(point.x - previous.point.x, point.y - previous.point.y) > 26) {
      lastTap.current = { at, point };
      return;
    }
    if (currentView.current.scale > ZOOM_THRESHOLD) {
      reset();
    } else {
      lastTap.current = null;
      setAnimate(true);
      update(zoomMapView(currentView.current, 2.2, point, point, rect));
    }
  };

  const zoomed = view.scale > ZOOM_THRESHOLD;
  const scaleText = view.scale.toFixed(1).replace(/\.0$/, "");
  const style = {
    transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
    "--map-pin-scale": view.scale ** -0.6,
  } as CSSProperties;

  return (
    <div className={className} data-province={province}>
      <div ref={viewport} className={`map-viewport${zoomed ? " zoomed" : ""}`} onClickCapture={click}>
        <div className={`map-canvas${animate ? " easing" : ""}`} style={style}>{children}</div>
      </div>
      {zoomed ? <button type="button" className="map-zoom-reset" onClick={reset}>{scaleText}× 复原</button> : null}
    </div>
  );
}
