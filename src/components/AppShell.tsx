import { NavLink, Outlet, useLocation } from "react-router-dom";
import { CalendarDays, ListChecks, PieChart, Settings, Plus, Sun, Moon } from "lucide-react";
import { useAppStore } from "../lib/store";
import { useAutoPayments, useAutoTopUps, useDailyPayments, useLiveMetalPrices } from "../lib/hooks";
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
  useDailyPayments();
  useAutoPayments();
  useAutoTopUps();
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

      {/* Phone: bottom tabs, with Add in the middle so it never covers the page */}
      <nav
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[var(--nav-bg)] backdrop-blur-xl backdrop-saturate-150 lg:hidden"
        aria-label="Main"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 px-1">
          {[...NAV.slice(0, 2), null, ...NAV.slice(2)].map((item) =>
            item === null ? (
              <button
                key="add"
                type="button"
                aria-label="Add entry"
                onClick={() => openEntry()}
                className="flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-semibold text-ink-2 transition-transform active:scale-95"
              >
                <span className="flex h-8 w-14 items-center justify-center rounded-full bg-primary text-on-primary shadow-card">
                  <Plus className="h-5 w-5" strokeWidth={2.5} />
                </span>
                Add
              </button>
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={({ isActive }) =>
                  cx(
                    "group flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-semibold transition-[color,transform] duration-150 active:scale-95",
                    lit(item.to, isActive) ? "text-accent" : "text-ink-3",
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={cx("flex h-8 w-14 items-center justify-center rounded-full transition-colors duration-300", lit(item.to, isActive) && "bg-accent-bg")}>
                      <item.icon className="h-5 w-5" />
                    </span>
                    {item.short}
                  </>
                )}
              </NavLink>
            ),
          )}
        </div>
      </nav>

      <EntryForm />
      <Toast />
      <WithdrawSheet />
    </div>
  );
}
