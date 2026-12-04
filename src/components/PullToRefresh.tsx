import { useEffect, useRef, useState } from "react";
import { BrandMark } from "./BrandMark";
import { cx } from "./styles";

/** How far (after the drag is slowed down) to pull before letting go reloads. */
const PULL = 64;
const MAX = 110;
/** Finger travel → how far the pill moves: follows at first, then resists. */
const resist = (dy: number) => Math.min(MAX, dy < 120 ? dy * 0.55 : 66 + (dy - 120) * 0.2);

/**
 * Pull down at the top of a page to reload the app: the latest data and,
 * after an update, the latest version (index.html is never cached). Touch
 * only; not while a form is open, and not when the swipe is sideways (a row
 * of chips).
 */
export function PullToRefresh() {
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const gesture = useRef<{ x: number; y: number; down: boolean | null } | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    if (refreshing) return;
    const set = (v: number) => {
      pullRef.current = v;
      setPull(v);
    };
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      const formOpen = document.body.style.overflow === "hidden" || (e.target as Element | null)?.closest?.('[role="dialog"]');
      gesture.current = e.touches.length > 1 || window.scrollY > 0 || formOpen ? null : { x: t.clientX, y: t.clientY, down: null };
    };
    const move = (e: TouchEvent) => {
      const g = gesture.current;
      if (!g) return;
      const t = e.touches[0];
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (g.down === null) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        g.down = dy > Math.abs(dx) && window.scrollY <= 0;
        if (g.down) setDragging(true);
      }
      if (!g.down) return;
      if (e.cancelable) e.preventDefault(); // the pill moves, not the page
      set(resist(Math.max(0, dy)));
    };
    const end = () => {
      const g = gesture.current;
      gesture.current = null;
      if (!g?.down) return;
      setDragging(false);
      if (pullRef.current >= PULL) {
        set(PULL);
        setRefreshing(true);
      } else set(0);
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchmove", move, { passive: false });
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
    };
  }, [refreshing]);

  useEffect(() => {
    if (!refreshing) return;
    // A moment to see it spin, then reload; the opening animation takes over.
    const timer = window.setTimeout(() => window.location.reload(), 450);
    return () => window.clearTimeout(timer);
  }, [refreshing]);

  const progress = Math.min(1, pull / PULL);
  const label = refreshing ? "Refreshing…" : progress >= 1 ? "Release to refresh" : "Pull to refresh";

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center"
      style={{
        transform: `translateY(${pull - 52}px)`,
        opacity: pull > 4 || refreshing ? 1 : 0,
        transition: dragging ? "none" : "transform 220ms ease-out, opacity 180ms ease-out",
      }}
      aria-hidden={!refreshing}
    >
      <div
        className="mt-[env(safe-area-inset-top)] flex items-center gap-2 rounded-full border border-line bg-surface py-1.5 pl-1.5 pr-3.5 shadow-card"
        role="status"
      >
        <span className="relative h-8 w-8 shrink-0">
          <svg viewBox="0 0 36 36" className={cx("absolute inset-0 h-full w-full", refreshing && "motion-safe:animate-[spin_0.9s_linear_infinite]")} aria-hidden="true">
            <g transform="rotate(-90 18 18)" fill="none" strokeWidth="2.5">
              <circle cx="18" cy="18" r="16" className="stroke-line" />
              <circle
                cx="18"
                cy="18"
                r="16"
                pathLength={1}
                strokeLinecap="round"
                strokeDasharray={refreshing ? "0.3 0.7" : `${progress} 1`}
                className="stroke-accent"
              />
            </g>
          </svg>
          <BrandMark className="absolute inset-[6px] rounded-[5px]" />
        </span>
        <span className="whitespace-nowrap text-[13px] font-semibold text-ink-2">{label}</span>
      </div>
    </div>
  );
}
