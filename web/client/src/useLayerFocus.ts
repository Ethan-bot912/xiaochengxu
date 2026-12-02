import { useEffectEvent, useLayoutEffect, useRef, type FocusEvent } from "react";

export function useLayerFocus(covered: boolean, fallback: () => HTMLElement | null) {
  const ref = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const restore = useEffectEvent(() => {
    const layer = ref.current;
    const contains = (element: Element | null) => layer?.contains(element) && !element?.closest("[inert]");
    if (contains(document.activeElement)) return;
    if (contains(lastFocus.current)) lastFocus.current?.focus({ preventScroll: true });
    if (!contains(document.activeElement)) fallback()?.focus({ preventScroll: true });
  });

  useLayoutEffect(() => {
    if (!covered) restore();
  }, [covered]);

  return {
    ref,
    onFocus(event: FocusEvent<HTMLDivElement>) {
      if (event.target instanceof HTMLElement && event.currentTarget.contains(event.target)) {
        lastFocus.current = event.target;
      }
    },
  };
}
