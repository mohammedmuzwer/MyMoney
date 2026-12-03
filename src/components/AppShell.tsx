import { NavLink, Outlet } from "react-router-dom";
import { CalendarDays, ListChecks, PieChart, Settings, Plus } from "lucide-react";
import { useAppStore } from "../lib/store";
import { useAutoTopUps, useDailyPayments } from "../lib/hooks";
import { Button } from "./ui";
import { cx } from "./styles";
import EntryForm from "./EntryForm";

const NAV = [
  { to: "/", label: "This month", short: "Month", icon: CalendarDays },
  { to: "/entries", label: "Entries", short: "Entries", icon: ListChecks },
  { to: "/wealth", label: "Wealth", short: "Wealth", icon: PieChart },
  { to: "/settings", label: "Settings", short: "Settings", icon: Settings },
];

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="figure flex h-9 w-9 items-center justify-center rounded-[12px] bg-primary text-[19px] text-on-primary shadow-card" aria-hidden="true">
        ₹
      </span>
      <span className="figure text-[21px] leading-none text-ink">My Money</span>
    </div>
  );
}

/**
 * App frame: a sidebar on laptops, a bottom tab bar on phones, and the
 * entry form, which any screen can open.
 */
export default function AppShell() {
  const openEntry = useAppStore((s) => s.openEntry);
  useDailyPayments();
  useAutoTopUps();

  return (
    <div className="min-h-screen">
      {/* Laptop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-surface px-4 py-6 lg:flex">
        <div className="px-2 pb-8">
          <Logo />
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
                  isActive ? "bg-accent-bg text-accent" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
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

      <main className="pb-36 lg:pb-14 lg:pl-64">
        <div className="mx-auto w-full max-w-5xl px-4 pt-5 sm:px-6 lg:px-10 lg:pt-9">
          <Outlet />
        </div>
      </main>

      {/* Phone: add button + bottom tabs */}
      <button
        type="button"
        aria-label="Add entry"
        onClick={() => openEntry()}
        className="fixed bottom-[92px] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-on-primary shadow-dialog transition-transform active:scale-95 lg:hidden"
      >
        <Plus className="h-6 w-6" strokeWidth={2.25} />
      </button>
      <nav
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[var(--nav-bg)] backdrop-blur-xl backdrop-saturate-150 lg:hidden"
        aria-label="Main"
      >
        <div className="mx-auto grid max-w-lg grid-cols-4 px-2">
          {NAV.map(({ to, short, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                cx(
                  "group flex flex-col items-center gap-1 pb-2 pt-2.5 text-[11px] font-semibold transition-colors",
                  isActive ? "text-accent" : "text-ink-3",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span className={cx("flex h-8 w-14 items-center justify-center rounded-full transition-colors", isActive && "bg-accent-bg")}>
                    <Icon className="h-5 w-5" />
                  </span>
                  {short}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <EntryForm />
    </div>
  );
}
