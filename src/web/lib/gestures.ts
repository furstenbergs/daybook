import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';

// Pointer-based gestures shared by task rows: drag-to-reorder (mouse drag or
// touch long-press) and swipe (touch only). No library needed.

let suppressClickUntil = 0;
/** Call in click handlers: true if the click is the tail of a drag/swipe. */
export const clickSuppressed = () => Date.now() < suppressClickUntil;
const suppressClick = () => {
  suppressClickUntil = Date.now() + 350;
};

const INTERACTIVE = 'button, input, textarea, select, a, label, [data-no-drag]';

let dragging = false;
// While dragging on touch, stop the page from scrolling.
document.addEventListener(
  'touchmove',
  (e) => {
    if (dragging) e.preventDefault();
  },
  { passive: false },
);

type Drop = { id: string; afterId: string | null; beforeId: string | null };

/** Reorder rows that are direct children of the list element and carry data-sort-id. */
export function useSortable(onDrop: (d: Drop) => void) {
  const listRef = useRef<HTMLDivElement>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const state = useRef<{
    id: string;
    /** Element that gets the pointer events (the row). */
    el: HTMLElement;
    /** Element that moves (the [data-sort-id] wrapper, so nothing clips it). */
    item: HTMLElement;
    startY: number;
    startX: number;
    pointerId: number;
    touch: boolean;
    active: boolean;
    timer?: ReturnType<typeof setTimeout>;
  } | null>(null);

  const rows = () =>
    Array.from(listRef.current?.querySelectorAll<HTMLElement>(':scope > [data-sort-id]') ?? []);

  const begin = () => {
    const s = state.current;
    if (!s) return;
    s.active = true;
    dragging = true;
    s.el.setPointerCapture(s.pointerId);
    s.item.classList.add('is-dragging');
    setDragId(s.id);
    if (s.touch) navigator.vibrate?.(10);
  };

  const end = () => {
    const s = state.current;
    if (s) {
      clearTimeout(s.timer);
      s.item.style.transform = '';
      s.item.classList.remove('is-dragging');
    }
    state.current = null;
    dragging = false;
    setDragId(null);
    setDropIndex(null);
  };

  useEffect(
    () => () => {
      dragging = false;
    },
    [],
  );

  const handlers = (id: string) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest(INTERACTIVE)) return;
      // Nested lists: the innermost row claims the gesture.
      e.stopPropagation();
      const touch = e.pointerType !== 'mouse';
      state.current = {
        id,
        el: e.currentTarget,
        item: e.currentTarget.closest<HTMLElement>('[data-sort-id]') ?? e.currentTarget,
        startX: e.clientX,
        startY: e.clientY,
        pointerId: e.pointerId,
        touch,
        active: false,
      };
      if (touch) state.current.timer = setTimeout(begin, 450);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const s = state.current;
      if (!s || s.pointerId !== e.pointerId) return;
      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      if (!s.active) {
        if (s.touch) {
          if (Math.hypot(dx, dy) > 8) {
            clearTimeout(s.timer);
            state.current = null;
          }
        } else if (Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) {
          begin();
        }
        return;
      }
      s.item.style.transform = `translateY(${dy}px)`;
      const others = rows().filter((r) => r.dataset.sortId !== s.id);
      let idx = others.length;
      for (let i = 0; i < others.length; i++) {
        const r = (others[i] as HTMLElement).getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) {
          idx = i;
          break;
        }
      }
      setDropIndex(idx);
    },
    onPointerUp: () => {
      const s = state.current;
      if (s?.active) {
        suppressClick();
        const others = rows()
          .map((r) => r.dataset.sortId as string)
          .filter((x) => x !== s.id);
        const idx = dropIndex ?? others.length;
        onDrop({ id: s.id, afterId: others[idx - 1] ?? null, beforeId: others[idx] ?? null });
      }
      end();
    },
    onPointerCancel: end,
  });

  return { listRef, handlers, dragId, dropIndex };
}

/** Touch swipe on a row: right = complete, left = reveal actions. */
export function useSwipe(opts: { onSwipeRight: () => void; actionsWidth: number }) {
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState(false);
  const s = useRef<{ x: number; y: number; id: number; swiping: boolean } | null>(null);

  return {
    offset: s.current?.swiping ? offset : open ? -opts.actionsWidth : 0,
    open,
    close: () => setOpen(false),
    handlers: {
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
        if (e.pointerType === 'mouse') return;
        s.current = { x: e.clientX, y: e.clientY, id: e.pointerId, swiping: false };
      },
      onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
        const st = s.current;
        if (!st || st.id !== e.pointerId || dragging) return;
        const dx = e.clientX - st.x;
        const dy = e.clientY - st.y;
        if (!st.swiping) {
          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5) st.swiping = true;
          else return;
        }
        const base = open ? -opts.actionsWidth : 0;
        setOffset(Math.max(-opts.actionsWidth - 20, Math.min(120, base + dx)));
      },
      onPointerUp: () => {
        const st = s.current;
        s.current = null;
        if (!st?.swiping) return;
        suppressClick();
        if (offset > 80) {
          setOpen(false);
          opts.onSwipeRight();
        } else {
          setOpen(offset < -opts.actionsWidth / 2);
        }
        setOffset(0);
      },
      onPointerCancel: () => {
        s.current = null;
        setOffset(0);
      },
    },
  };
}
