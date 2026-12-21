import { useEffect, useState } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'summary',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Returns visible, enabled focusable elements inside a container (e.g., modal dialog).
 */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
    return el.getClientRects().length > 0;
  });
}

/**
 * Traps Tab and Shift+Tab keyboard focus strictly within the provided dialog container.
 */
export function trapFocusKeyDown(e: KeyboardEvent, container: HTMLElement | null): boolean {
  if (e.key !== 'Tab' || !container) return false;

  const focusables = getFocusableElements(container);
  if (focusables.length === 0) {
    e.preventDefault();
    container.focus();
    return true;
  }

  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  const active = document.activeElement as HTMLElement | null;

  if (!active || !container.contains(active)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
    return true;
  }

  if (focusables.length === 1) {
    e.preventDefault();
    first.focus();
    return true;
  }

  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
    return true;
  }

  if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
    return true;
  }

  return false;
}

/**
 * Computes the next index for WAI-ARIA roving tabindex widgets (tablist / radiogroup).
 */
export function getRovingIndex(
  key: string,
  currentIndex: number,
  count: number,
  orientation: 'horizontal' | 'both' = 'horizontal',
): number | null {
  if (count <= 0) return null;
  const allowVertical = orientation === 'both';

  if (key === 'ArrowRight' || (allowVertical && key === 'ArrowDown')) {
    return (currentIndex + 1) % count;
  }
  if (key === 'ArrowLeft' || (allowVertical && key === 'ArrowUp')) {
    return (currentIndex - 1 + count) % count;
  }
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return count - 1;
  }
  return null;
}

/**
 * Tracks whether the viewport is below a breakpoint (max-width in px) so responsive
 * tablist/tabpanel semantics are active only when tabs are actually rendered.
 */
export function useIsCompactViewport(maxWidthPx: number): boolean {
  const query = `(max-width: ${maxWidthPx}px)`;
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}
