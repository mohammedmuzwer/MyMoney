import { useRef, useState, type ReactNode, type TouchEvent } from "react";
import { useAppStore } from "../lib/store";

/** How far, how straight and how quick a swipe has to be to change month. */
const SWIPE_PX = 70;
const SWIPE_MS = 700;
/** Swipes starting this close to a side are left to the phone (Safari's back gesture). */
const EDGE_PX = 24;

/** Inside something that scrolls sideways (a row of accounts or tabs): the swipe scrolls that instead. */
const inSideScroller = (el: Element | null) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth <= n.clientWidth + 1) continue;
    const x = getComputedStyle(n).overflowX;
    if (x === "auto" || x === "scroll") return true;
  }
  return false;
};

/**
 * The month's page on This month and Entries: swipe left for the next month,
 * right for the one before, and the new month slides in from that side
 * (also when changed with the arrows).
 */
export function MonthSlide({ children }: { children: ReactNode }) {
  const month = useAppStore((s) => s.month);
  const moves = useAppStore((s) => s.monthMoves);
  const dir = useAppStore((s) => s.monthDir);
  const shiftMonth = useAppStore((s) => s.shiftMonth);
  // No slide when the screen first opens; only once the month changes here.
  const [firstMoves] = useState(moves);
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);

  const start = (e: TouchEvent) => {
    const t = e.touches[0];
    const el = e.target as Element;
    const skip =
      e.touches.length > 1 ||
      t.clientX < EDGE_PX ||
      t.clientX > window.innerWidth - EDGE_PX ||
      document.body.style.overflow === "hidden" ||
      // Charts you drag along (the forecast) and anything marked to keep its swipes.
      !!el.closest?.('input, textarea, select, [role="dialog"], [role="slider"], [data-no-swipe]') ||
      inSideScroller(el);
    swipe.current = skip ? null : { x: t.clientX, y: t.clientY, t: e.timeStamp };
  };
  const end = (e: TouchEvent) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.8 || e.timeStamp - s.t > SWIPE_MS) return;
    shiftMonth(dx < 0 ? 1 : -1);
  };

  return (
    <div
      key={`${month.year}-${month.month}`}
      className={moves === firstMoves ? undefined : dir > 0 ? "animate-from-right" : "animate-from-left"}
      onTouchStart={start}
      onTouchEnd={end}
      onTouchCancel={() => (swipe.current = null)}
    >
      {children}
    </div>
  );
}
