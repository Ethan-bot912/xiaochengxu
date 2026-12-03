import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

const SWIPE_WIDTH = 76;
const SNAP_DISTANCE = 32;

export function isHorizontalSwipe(dx: number, dy: number): boolean {
  return Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.25;
}

export function clampSwipeOffset(offset: number): number {
  return Math.max(-SWIPE_WIDTH, Math.min(0, offset));
}

export function settleSwipe(open: boolean, dx: number): boolean {
  return open ? dx <= SNAP_DISTANCE : dx < -SNAP_DISTANCE;
}

export function exceededTapSlop(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > 6;
}

type Gesture = { id: number; x: number; y: number; axis?: "horizontal" | "vertical" };

export function SwipeRow({
  className,
  deleteLabel,
  onDelete,
  children,
}: {
  className?: string;
  deleteLabel: string;
  onDelete: () => void;
  children: ReactNode;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [open, setOpen] = useState(false);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const offset = dragOffset ?? (open ? -SWIPE_WIDTH : 0);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: globalThis.PointerEvent) => {
      if (!rowRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  const cancelGesture = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    setDragOffset(null);
  };

  return (
    <div
      ref={rowRef}
      className={className ? `swipe-row ${className}` : "swipe-row"}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick.current = false;
        gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }}
      onPointerMove={(event) => {
        const active = gesture.current;
        if (!active || active.id !== event.pointerId) return;
        const dx = event.clientX - active.x;
        const dy = event.clientY - active.y;
        suppressClick.current ||= exceededTapSlop(dx, dy);
        if (!active.axis) {
          if (isHorizontalSwipe(dx, dy)) {
            active.axis = "horizontal";
            event.currentTarget.setPointerCapture(event.pointerId);
          } else if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
            active.axis = "vertical";
          }
        }
        if (active.axis === "horizontal") {
          setDragOffset(clampSwipeOffset((open ? -SWIPE_WIDTH : 0) + dx));
        }
      }}
      onPointerUp={(event) => {
        const active = gesture.current;
        if (!active || active.id !== event.pointerId) return;
        const dx = event.clientX - active.x;
        suppressClick.current ||= exceededTapSlop(dx, event.clientY - active.y);
        if (active.axis === "horizontal") setOpen(settleSwipe(open, dx));
        cancelGesture(event);
      }}
      onPointerLeave={(event) => {
        if (gesture.current?.axis !== "horizontal") cancelGesture(event);
      }}
      onPointerCancel={cancelGesture}
      onLostPointerCapture={(event) => {
        if (event.target === event.currentTarget) cancelGesture(event);
      }}
      onClickCapture={(event) => {
        if (suppressClick.current && event.detail > 0) {
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" && !open) {
          event.preventDefault();
          setOpen(true);
        } else if (event.key === "Escape" && open) {
          event.preventDefault();
          if (!contentRef.current?.contains(event.target as Node)) contentRef.current?.focus();
          setOpen(false);
        }
      }}
    >
      <div
        className={dragOffset === null ? "swipe-row-track" : "swipe-row-track dragging"}
        style={{ transform: `translateX(${offset}px)` }}
      >
        <div
          ref={contentRef}
          className="swipe-row-content"
          tabIndex={-1}
          onDragStart={(event) => event.preventDefault()}
          onClickCapture={(event) => {
            if (!open) return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }}
        >
          {children}
        </div>
        <div className="swipe-action-pane" style={{ width: SWIPE_WIDTH }}>
          <button
            type="button"
            className="swipe-del-btn"
            aria-label={deleteLabel}
            tabIndex={open ? 0 : -1}
            onClick={(event) => {
              event.stopPropagation();
              if (!open && event.detail !== 0) return;
              setOpen(false);
              onDelete();
            }}
          >
            删除
          </button>
        </div>
      </div>
    </div>
  );
}
