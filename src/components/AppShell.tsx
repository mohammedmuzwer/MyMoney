import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, House, ListChecks, PieChart, Repeat, Settings, Plus, Sun, Moon } from "lucide-react";
import { isCurrentMonth, useAppStore } from "../lib/store";
import { monthLabel } from "../lib/format";
import { useAutoPayments, useAutoTopUps, useDailyPayments, useLaterEntriesToDue, useLiveMetalPrices } from "../lib/hooks";
import { Button, IconButton } from "./ui";
import { useTheme } from "../lib/theme";
import { cx } from "./styles";
import EntryForm from "./EntryForm";
import WithdrawSheet from "./WithdrawSheet";
import { BrandMark } from "./BrandMark";
import { PullToRefresh } from "./PullToRefresh";
import { Toast } from "./Toast";

const NAV = [
  { to: "/", label: "Home", short: "Home", icon: House },
  { to: "/month", label: "This month", short: "Month", icon: CalendarDays },
  { to: "/entries", label: "Entries", short: "Entries", icon: ListChecks },
  { to: "/subscriptions", label: "Subscriptions", short: "Subs", icon: Repeat },
  { to: "/wealth", label: "Wealth", short: "Wealth", icon: PieChart },
  { to: "/settings", label: "Settings", short: "Settings", icon: Settings },
];

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark className="h-9 w-9 shrink-0 rounded-[10px] shadow-card" />
      <span className="text-[20px] font-extrabold leading-none tracking-[-0.02em] text-ink">My Money</span>
    </div>
  );
}

/** Sun / moon: flips between light and dark (Settings → Appearance has Auto too). */
function ThemeSwitch() {
  const { dark, setChoice } = useTheme();
  return (
    <IconButton label={dark ? "Switch to light mode" : "Switch to dark mode"} onClick={() => setChoice(dark ? "light" : "dark")}>
      {dark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </IconButton>
  );
}

/** Back to the top of the page: a quick glide, or a jump with reduced motion. */
const scrollToTop = () =>
  window.scrollTo({ top: 0, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

/** How far down the page the slim bar at the top comes in: about when the page's own title has gone. */
const TOP_BAR_AFTER_PX = 56;

/** The slim bar's title for a page, and whether it changes month (This month, Entries). */
function topBarFor(pathname: string): { title: string; overline?: string; months: boolean } | null {
  if (pathname === "/") return { title: "Home", months: false };
  if (pathname.startsWith("/month")) return { title: "", months: true };
  if (pathname.startsWith("/entries")) return { title: "", overline: "Entries", months: true };
  if (pathname.startsWith("/subscriptions")) return { title: "Subscriptions", months: false };
  if (pathname.startsWith("/wealth")) return { title: "Wealth", months: false };
  if (pathname.startsWith("/settings")) return { title: "Settings", months: false };
  if (pathname.startsWith("/year")) return { title: `${pathname.split("/")[2] || new Date().getFullYear()} in review`, months: false };
  return null;
}

/**
 * On phones, once the page's big title scrolls away, a slim frosted bar keeps
 * it at the top (with the month arrows on This month and Entries). Tap the
 * title to go back up.
 */
function TopBar({ pathname }: { pathname: string }) {
  const month = useAppStore((s) => s.month);
  const shiftMonth = useAppStore((s) => s.shiftMonth);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const check = () => setShown(window.scrollY > TOP_BAR_AFTER_PX);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, [pathname]);
  const bar = topBarFor(pathname);
  if (!bar) return null;
  const title = bar.months ? monthLabel(month.year, month.month) : bar.title;
  const arrow = "flex h-10 w-10 items-center justify-center rounded-full text-ink-2 transition-colors active:bg-surface-2 disabled:opacity-30";

  return (
    <div
      className={cx(
        "fixed inset-x-0 top-0 z-30 border-b border-line bg-[var(--nav-bg)] pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150 transition-[opacity,transform] duration-300 ease-out lg:hidden",
        shown ? "translate-y-0 opacity-100" : "pointer-events-none -translate-y-full opacity-0",
      )}
      aria-hidden={!shown}
      inert={!shown}
    >
      <div className="mx-auto flex h-12 max-w-lg items-center justify-between px-2">
        {bar.months ? (
          <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)} className={arrow}>
            <ChevronLeft className="h-5 w-5" />
          </button>
        ) : (
          <span className="w-10" />
        )}
        <button type="button" onClick={scrollToTop} className="flex min-w-0 flex-1 flex-col items-center justify-center leading-tight" aria-label={`${bar.overline ? `${bar.overline}, ` : ""}${title}. Back to the top`}>
          {bar.overline && <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-3">{bar.overline}</span>}
          <span className="truncate text-[15px] font-semibold text-ink">{title}</span>
        </button>
        {bar.months ? (
          <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)} disabled={isCurrentMonth(month)} className={arrow}>
            <ChevronRight className="h-5 w-5" />
          </button>
        ) : (
          <span className="w-10" />
        )}
      </div>
    </div>
  );
}

/** How far you keep scrolling down the page before the tab bar tucks away, and up before it comes back. */
const TUCK_HIDE_PX = 56;
const TUCK_SHOW_PX = 28;
/**
 * The tab bar's motion: it eases away and fades only at the end; it glides
 * back a touch slower, so you see it coming. Add shrinks just after the bar
 * starts to go and grows back as it returns.
 */
const EASE_AWAY = "cubic-bezier(0.4, 0, 0.2, 1)";
const EASE_BACK = "cubic-bezier(0.22, 1, 0.36, 1)";
const BAR_MOTION = {
  away: `transform 520ms ${EASE_AWAY}, opacity 320ms ease 200ms`,
  back: `transform 580ms ${EASE_BACK}, opacity 280ms ease`,
};
const ADD_MOTION = {
  away: `height 460ms ${EASE_AWAY} 140ms, padding 460ms ${EASE_AWAY} 140ms, transform 150ms ease`,
  back: `height 540ms ${EASE_BACK}, padding 540ms ${EASE_BACK}, transform 150ms ease`,
};
const ADD_ICON_MOTION = { away: `transform 460ms ${EASE_AWAY} 140ms`, back: `transform 540ms ${EASE_BACK}` };

/** Near the top of a page the tab bar always shows. */
const TUCK_BELOW_PX = 64;

/**
 * True while the phone tab bar is tucked away: you're moving down the page
 * (swiping up). Moving back up, reaching the top, or changing tab brings it
 * back.
 */
function useTucked(pathname: string): [boolean, (tucked: boolean) => void] {
  // Kept with the page it's for, so a new tab starts with the bar shown.
  const [state, setState] = useState({ page: pathname, tucked: false });
  const tucked = state.page === pathname && state.tucked;
  const set = useCallback(
    (next: boolean) => setState((s) => (s.page === pathname && s.tucked === next ? s : { page: pathname, tucked: next })),
    [pathname],
  );
  useEffect(() => {
    let last = window.scrollY;
    let run = 0; // how far it has gone in the current direction: + down the page, - up
    const scrolled = () => {
      const y = window.scrollY;
      // iPhone's bounce past either end isn't a change of direction.
      if (y < 0 || y > document.documentElement.scrollHeight - window.innerHeight) return;
      const dy = y - last;
      last = y;
      if (y <= TUCK_BELOW_PX) {
        run = 0;
        set(false);
        return;
      }
      if (dy === 0) return;
      run = Math.sign(dy) === Math.sign(run) ? run + dy : dy;
      if (run > TUCK_HIDE_PX) set(true);
      else if (run < -TUCK_SHOW_PX) set(false);
    };
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => window.removeEventListener("scroll", scrolled);
  }, [set]);
  return [tucked, set];
}

/** Scrolls the bar just enough that its lit tab shows whole. */
function showLit(bar: HTMLElement) {
  const tab = bar.querySelector("[data-lit]")?.closest("a");
  if (!tab) return;
  const pad = 6;
  if (tab.offsetLeft - pad < bar.scrollLeft) bar.scrollTo({ left: tab.offsetLeft - pad, behavior: "smooth" });
  else if (tab.offsetLeft + tab.offsetWidth + pad > bar.scrollLeft + bar.clientWidth)
    bar.scrollTo({ left: tab.offsetLeft + tab.offsetWidth + pad - bar.clientWidth, behavior: "smooth" });
}

/**
 * Phone: the tabs as round buttons in a floating glass bar on the left; the
 * lit one opens into a pill with its name. When they don't all fit, the bar
 * scrolls sideways (its edges fade to say so) and keeps the lit one in view.
 * Add is a tab of its own docked to the right edge, under the thumb. Moving
 * down the page tucks the bar away and makes Add smaller; moving back up
 * brings both back.
 */
function PhoneTabs({
  lit,
  onTap,
  onAdd,
}: {
  lit: (to: string, isActive: boolean) => boolean;
  onTap: (to: string) => (e: MouseEvent) => void;
  onAdd: () => void;
}) {
  const { pathname } = useLocation();
  const [tucked, setTucked] = useTucked(pathname);
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? null : tucked ? "away" : "back";
  const track = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  // Which edges have more tabs past them, as it scrolls or a tab opens.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const sizes = new ResizeObserver(update);
    sizes.observe(el);
    for (const tab of Array.from(el.children)) sizes.observe(tab);
    // Once a tab has opened out (its name's width settles), bring it into view.
    const opened = (e: TransitionEvent) => {
      if (e.propertyName === "max-width") showLit(el);
    };
    el.addEventListener("transitionend", opened);
    return () => {
      el.removeEventListener("scroll", update);
      el.removeEventListener("transitionend", opened);
      sizes.disconnect();
    };
  }, []);

  // A new tab lit: bring it into view now; again once it has opened out (above).
  useEffect(() => {
    if (track.current) showLit(track.current);
  }, [pathname]);

  const fade = `linear-gradient(to right, ${more.left ? "transparent" : "#000"}, #000 22px, #000 calc(100% - 22px), ${more.right ? "transparent" : "#000"})`;
  return (
    <nav
      className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 pb-[max(12px,calc(env(safe-area-inset-bottom)-8px))] pl-3 lg:hidden"
      aria-label="Main"
    >
      <div
        // Tabbing onto a tucked-away tab with the keyboard brings the bar back.
        onFocus={() => setTucked(false)}
        className={cx(
          "dock min-w-0 max-w-md flex-1 rounded-full p-[5px] will-change-transform",
          tucked ? "pointer-events-none translate-y-[calc(100%+48px)] opacity-0" : "pointer-events-auto",
        )}
        style={{ transition: motion ? BAR_MOTION[motion] : "none" }}
      >
        <div
          ref={track}
          className="no-scrollbar relative flex items-center justify-between gap-1 overflow-x-auto overscroll-x-contain rounded-full"
          style={{ maskImage: fade, WebkitMaskImage: fade }}
        >
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              onClick={onTap(item.to)}
              aria-label={item.label}
              className="flex h-11 shrink-0 items-center rounded-full bg-[var(--dock-bubble)] transition-transform duration-150 active:scale-95"
            >
              {({ isActive }) => {
                const on = lit(item.to, isActive);
                return (
                  <>
                    <span
                      data-lit={on || undefined}
                      className={cx(
                        "flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors duration-300",
                        on ? "bg-primary text-on-primary" : "text-ink-3",
                      )}
                    >
                      {/* A new icon when it lights, so its little bounce plays. */}
                      <item.icon key={on ? "on" : "off"} className={cx("h-5 w-5", on && "animate-tab-pop")} strokeWidth={on ? 2.3 : 1.9} />
                    </span>
                    <span
                      aria-hidden="true"
                      className={cx(
                        "overflow-hidden whitespace-nowrap text-[13px] font-semibold text-ink transition-[max-width,opacity,padding] ease-[cubic-bezier(0.32,1.2,0.5,1)] motion-reduce:transition-none",
                        on ? "max-w-[110px] pl-2 pr-3.5 opacity-100 duration-500" : "max-w-0 px-0 opacity-0 duration-200",
                      )}
                    >
                      {item.short}
                    </span>
                  </>
                );
              }}
            </NavLink>
          ))}
        </div>
      </div>
      <button
        type="button"
        aria-label="Add entry"
        onClick={onAdd}
        className={cx(
          "pointer-events-auto ml-auto flex shrink-0 origin-right items-center rounded-l-full bg-primary text-on-primary shadow-[var(--add-shadow)] active:scale-95",
          tucked ? "h-11 pl-3.5 pr-[max(14px,calc(env(safe-area-inset-right)+10px))]" : "h-[54px] pl-[18px] pr-[max(20px,calc(env(safe-area-inset-right)+14px))]",
        )}
        style={{ transition: motion ? ADD_MOTION[motion] : "none" }}
      >
        <Plus className={cx("h-6 w-6", tucked && "scale-[0.84]")} style={{ transition: motion ? ADD_ICON_MOTION[motion] : "none" }} strokeWidth={2.5} />
      </button>
    </nav>
  );
}

/**
 * App frame: a sidebar on laptops, a bottom tab bar on phones, and the
 * entry form, which any screen can open.
 */
export default function AppShell() {
  const openEntry = useAppStore((s) => s.openEntry);
  // The year in review is opened from This month, so that tab stays lit.
  const { pathname } = useLocation();
  const onYear = pathname.startsWith("/year");
  const lit = (to: string, isActive: boolean) => isActive || (to === "/month" && onYear);
  /** Tapping the tab you're already on takes you back to its top, as in iPhone apps. */
  const tapTab = (to: string) => (e: MouseEvent) => {
    if (pathname !== to) return;
    e.preventDefault();
    scrollToTop();
  };
  useDailyPayments();
  useAutoPayments();
  useAutoTopUps();
  useLaterEntriesToDue();
  useLiveMetalPrices();

  return (
    <div className="min-h-screen">
      {/* Laptop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface px-4 py-6 lg:flex">
        <div className="flex items-center justify-between gap-2 pb-8 pl-2">
          <Logo />
          <ThemeSwitch />
        </div>
        <nav className="flex flex-col gap-1" aria-label="Main">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={tapTab(to)}
              className={({ isActive }) =>
                cx(
                  "flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors",
                  lit(to, isActive) ? "bg-accent-bg text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
                )
              }
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </NavLink>
          ))}
        </nav>
        <Button variant="primary" full size="lg" className="mt-auto" icon={<Plus className="h-4 w-4" />} onClick={() => openEntry()}>
          Add entry
        </Button>
      </aside>

      <PullToRefresh>
        <main className="pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-14 lg:pl-64">
          <div className="mx-auto w-full max-w-5xl px-4 pt-5 sm:px-6 lg:px-10 lg:pt-9">
            {/* Each screen rises in as you go to it. */}
            <div key={pathname} className="animate-page">
              <Outlet />
            </div>
          </div>
        </main>
      </PullToRefresh>

      <TopBar pathname={pathname} />

      {/* The page fades out under the bar, so text doesn't run into it. */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-[calc(96px+env(safe-area-inset-bottom))] lg:hidden"
        style={{ background: "linear-gradient(to top, color-mix(in srgb, var(--bg) 90%, transparent) 35%, transparent)" }}
      />

      <PhoneTabs lit={lit} onTap={tapTab} onAdd={() => openEntry()} />

      <EntryForm />
      <Toast />
      <WithdrawSheet />
    </div>
  );
}
