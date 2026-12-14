import { useEffect, useState, type MouseEvent } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, ListChecks, PieChart, Repeat, Settings, Plus, Sun, Moon } from "lucide-react";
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
  { to: "/", label: "This month", short: "Month", icon: CalendarDays },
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
  if (pathname === "/") return { title: "", months: true };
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

/**
 * App frame: a sidebar on laptops, a bottom tab bar on phones, and the
 * entry form, which any screen can open.
 */
export default function AppShell() {
  const openEntry = useAppStore((s) => s.openEntry);
  // The year in review is opened from This month, so that tab stays lit.
  const { pathname } = useLocation();
  const onYear = pathname.startsWith("/year");
  const lit = (to: string, isActive: boolean) => isActive || (to === "/" && onYear);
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

      {/*
        Phone: the five tabs as round buttons in a floating glass bar. The lit
        one opens into a pill with its name where there's room (phones 420px
        and wider); on narrower ones it's just filled. Add sits on its own
        beside it, under the thumb.
      */}
      <nav
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 px-4 pb-[max(12px,calc(env(safe-area-inset-bottom)-8px))] lg:hidden"
        aria-label="Main"
      >
        <div className="mx-auto flex max-w-md items-center gap-2">
          <div className="dock pointer-events-auto flex min-w-0 flex-1 items-center justify-between gap-1 rounded-full p-[5px]">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                onClick={tapTab(item.to)}
                aria-label={item.label}
                className={({ isActive }) =>
                  cx(
                    "flex h-11 min-w-11 basis-11 items-center overflow-hidden rounded-full bg-[var(--dock-bubble)] transition-[flex-grow,transform] duration-500 ease-[cubic-bezier(0.32,1.2,0.5,1)] active:scale-95 motion-reduce:transition-none",
                    lit(item.to, isActive) ? "grow max-[419px]:grow-0" : "grow-0",
                  )
                }
              >
                {({ isActive }) => {
                  const on = lit(item.to, isActive);
                  return (
                    <>
                      <span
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
                          "min-w-0 truncate pl-2 pr-3 text-[13px] font-semibold text-ink transition-opacity motion-reduce:transition-none max-[419px]:hidden",
                          on ? "opacity-100 delay-150 duration-300" : "opacity-0 duration-100",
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
          <button
            type="button"
            aria-label="Add entry"
            onClick={() => openEntry()}
            className="pointer-events-auto flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full bg-primary text-on-primary shadow-[var(--add-shadow)] transition-transform duration-150 active:scale-90"
          >
            <Plus className="h-6 w-6" strokeWidth={2.5} />
          </button>
        </div>
      </nav>

      <EntryForm />
      <Toast />
      <WithdrawSheet />
    </div>
  );
}
