import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * After the user adds a card, keep the add-card box (and its search field) exactly
 * where it was: same scroll, same focus. Never move focus to the in-binder filter.
 */
export function restoreAddBox(input: HTMLElement | null | undefined, y: number): void {
  const view = globalThis as unknown as { scrollTo: (x: number, y: number) => void; scrollY: number };
  const apply = () => {
    if (typeof view.scrollTo === 'function') view.scrollTo(0, y);
    input?.focus({ preventScroll: true });
    if (typeof view.scrollTo === 'function') view.scrollTo(0, y);
  };
  apply();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      apply();
      requestAnimationFrame(apply);
    });
  }
  setTimeout(apply, 0);
  setTimeout(apply, 50);
  setTimeout(apply, 300);
}

export function useStayInAddBox<T extends HTMLElement = HTMLInputElement>(): {
  ref: RefObject<T | null>;
  stay: (opts?: { focus?: boolean }) => void;
} {
  const ref = useRef<T | null>(null);
  const pending = useRef<{ y: number; focus: boolean } | null>(null);

  const stay = useCallback((opts?: { focus?: boolean }) => {
    pending.current = { y: window.scrollY, focus: opts?.focus !== false };
    restoreAddBox(pending.current.focus ? ref.current : null, pending.current.y);
  }, []);

  useLayoutEffect(() => {
    const snap = pending.current;
    if (!snap) return;
    restoreAddBox(snap.focus ? ref.current : null, snap.y);
    const t = window.setTimeout(() => {
      if (pending.current === snap) pending.current = null;
    }, 400);
    return () => window.clearTimeout(t);
  });

  return { ref, stay };
}

/**
 * Add-card surfaces that must keep the add box in view and focused after a pick.
 * The Search page and Portfolio have no add-card box (Search looks cards up;
 * Portfolio only lists already-owned entries).
 */
export const ADD_BOX_FLOWS = {
  binderQuickAdd: 'src/components/CollectionView.tsx',
  setPage: 'src/components/CollectionView.tsx',
  wishlistPicker: 'src/components/CardPicker.tsx',
  boxCheckPulls: 'src/components/BoxCheck.tsx',
  addToWishlist: 'src/components/Wishlist.tsx',
} as const;
