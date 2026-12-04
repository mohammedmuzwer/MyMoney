import { useEffect, useRef, useState, type ReactNode } from "react";
import { BrandMark } from "./BrandMark";
import { cx } from "./styles";

/** How far the page has to come down before letting go reloads. */
const PULL = 72;
const MAX = 120;
/** Finger travel → how far the page moves: follows at first, then resists. */
const resist = (dy: number) => Math.min(MAX, dy < 130 ? dy * 0.6 : 78 + (dy - 130) * 0.22);
const PILL = 46;

/**
 * Pull down at the top of a page to reload the app: the latest data and,
 * after an update, the latest version (index.html is never cached). The page
 * slides down and the logo shows in the gap above it. Touch only; not while
 * a form is open, and not when the swipe is sideways (a row of chips).
 */
export function PullToRefresh({ children }: { children: ReactNode }) {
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
      if (e.cancelable) e.preventDefault(); // we move the page, not the browser's bounce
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
    const timer = window.setTimeout(() => window.location.reload(), 500);
    return () => window.clearTimeout(timer);
  }, [refreshing]);

  const progress = Math.min(1, pull / PULL);
  const label = refreshing ? "Refreshing…" : progress >= 1 ? "Release to refresh" : "Pull to refresh";
  const ease = dragging ? "none" : "transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 200ms ease-out";

  return (
    <>
      {/* The logo, in the gap above the page: centred in it once there's room. */}
      <div
        className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-20 flex justify-center"
        style={{
          transform: `translateY(${Math.max(2, (pull - PILL) / 2)}px) scale(${0.85 + 0.15 * progress})`,
          opacity: refreshing ? 1 : Math.min(1, Math.max(0, (pull - 12) / 36)),
          transition: ease,
        }}
        aria-hidden={!refreshing}
      >
        <div className="flex items-center gap-2 rounded-full border border-line bg-surface py-1.5 pl-1.5 pr-3.5 shadow-card" role="status">
          <span className="relative h-8 w-8 shrink-0">
            <svg
              viewBox="0 0 36 36"
              className={cx("absolute inset-0 h-full w-full", refreshing && "motion-safe:animate-[spin_0.9s_linear_infinite]")}
              aria-hidden="true"
            >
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
      {/* The page itself slides down. No transform or z-index at rest: forms inside are fixed sheets. */}
      <div style={{ transform: pull > 0 ? `translateY(${pull}px)` : "none", transition: ease }}>
        {children}
      </div>
    </>
  );
}
