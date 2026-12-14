import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Banknote,
  CalendarClock,
  Check,
  ChevronRight,
  CreditCard,
  Landmark,
  PieChart,
  Repeat,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useAppStore } from "../lib/store";
import { useMonthEntries, useSafeToSpend } from "../lib/hooks";
import { summarize, type MonthSummary } from "../lib/entries";
import { upcomingPayments } from "../lib/bills";
import { netWorthParts } from "../lib/wealth";
import { lookupCategory } from "../lib/categories";
import { compactRupees, ordinal, pct, rupees, shortDate } from "../lib/format";
import { greeting, spendingByDay, spendingSlices, type Slice, type SpendDay } from "../lib/home";
import { subscriptionsView } from "../lib/subscriptions";
import type { Account, AccountType, Transaction } from "../lib/types";
import { AccountSheet } from "../components/AccountSheet";
import { AskButton, AskSheet } from "../components/AskMoney";
import { EntryList } from "../components/entries";
import { AccountForm } from "./settings/AccountForm";
import { Button, Card, EmptyState, Money, ScreenSkeleton, Skeleton, SkeletonRows } from "../components/ui";
import { cx } from "../components/styles";

const DATE = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long" });
const MONTH = new Intl.DateTimeFormat("en-IN", { month: "long" });

/** Questions offered on the Ask tile, one a day. */
const ASK_IDEAS = [
  "How much did I spend on food this month?",
  "Can I afford ₹20,000 this month?",
  "Where can I cut back?",
  "What's coming up this week?",
  "How long to save ₹1 lakh?",
  "Anything unusual this month?",
  "How does this month compare with last?",
];

const ACCOUNT_ICON: Record<AccountType, LucideIcon> = {
  bank: Landmark,
  upi: Smartphone,
  wallet: Wallet,
  cash: Banknote,
  credit: CreditCard,
};

/**
 * Home: your money at a glance, as tiles. Safe to spend today, big; what's
 * gone out this month, net worth, the next payment, subscriptions, where the
 * spending goes, accounts, the latest entries, and Ask. Each tile opens the
 * page with the detail. Always today's month (This month has the switcher).
 */
export default function HomeScreen() {
  const loaded = useAppStore((s) => s.loaded);
  const accounts = useAppStore((s) => s.accounts);
  const investments = useAppStore((s) => s.investments);
  const loans = useAppStore((s) => s.loans);
  const editEntry = useAppStore((s) => s.editEntry);
  const now = new Date();
  const entries = useMonthEntries(now.getFullYear(), now.getMonth());
  const summary = useMemo(() => summarize(entries ?? []), [entries]);
  const [checking, setChecking] = useState<Account | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [addingAccount, setAddingAccount] = useState(false);
  const [asking, setAsking] = useState(false);

  if (!loaded) return <ScreenSkeleton />;

  if (accounts.length === 0) {
    return (
      <>
        <Card className="mx-auto mt-6 max-w-md">
          <EmptyState
            icon={<Wallet className="h-5 w-5" />}
            title="Add your first account"
            body="Your bank account, UPI or cash. Then log your salary and what you spend, and Home shows how you're doing."
            action={
              <Button variant="primary" onClick={() => setAddingAccount(true)}>
                Add account
              </Button>
            }
          />
        </Card>
        <AccountForm open={addingAccount} onClose={() => setAddingAccount(false)} />
      </>
    );
  }

  const worth = netWorthParts(accounts, investments, loans);
  const month = MONTH.format(now);

  return (
    <div>
      <header className="mb-5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-ink-3">{DATE.format(now)}</p>
          <h1 className="figure mt-0.5 text-[30px] leading-tight text-ink">{greeting(now)}</h1>
        </div>
        <AskButton onClick={() => setAsking(true)} />
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <SafeTile summary={summary} loading={entries === null} month={month} className="col-span-2 lg:row-span-2" />
        <SpentTile summary={summary} entries={entries} now={now} month={month} />
        <WorthTile cash={worth.cash} invested={worth.invested} owed={worth.owed} total={worth.total} />
        <DueTile entries={entries} now={now} />
        <SubscriptionsTile entries={entries} now={now} />
        <WhereTile summary={summary} loading={entries === null} month={month} className="col-span-2" />
        <AccountsTile accounts={accounts} onOpen={setChecking} className="col-span-2" />
        <RecentTile entries={entries} onOpen={editEntry} className="col-span-2" />
        <AskTile onAsk={() => setAsking(true)} now={now} className="col-span-2" />
      </div>

      <AccountSheet account={checking} onClose={() => setChecking(null)} onEdit={setEditingAccount} />
      <AccountForm open={!!editingAccount} onClose={() => setEditingAccount(null)} account={editingAccount} />
      <AskSheet open={asking} onClose={() => setAsking(false)} />
    </div>
  );
}

// ─── Tiles ────────────────────────────────────────

const TILE =
  "group flex min-w-0 flex-col rounded-[22px] border border-line bg-surface p-4 text-left shadow-card transition-transform duration-150 active:scale-[0.98] sm:p-5";

/**
 * A tile's heading: a small mark in its colour and an arrow, then the label.
 * `inline` (wide tiles) puts the label beside the mark.
 */
function TileHead({ icon: Icon, label, color, inline }: { icon: LucideIcon; label: string; color: string; inline?: boolean }) {
  const mark = (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
      style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}
      aria-hidden="true"
    >
      <Icon className="h-4 w-4" strokeWidth={2.2} />
    </span>
  );
  const arrow = <ChevronRight className="h-4 w-4 shrink-0 text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />;
  if (inline) {
    return (
      <div className="flex items-center gap-2.5">
        {mark}
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink-2">{label}</span>
        {arrow}
      </div>
    );
  }
  return (
    <>
      <div className="flex items-center justify-between">
        {mark}
        {arrow}
      </div>
      <span className="mt-3 truncate text-[12.5px] font-semibold text-ink-3">{label}</span>
    </>
  );
}

/** "In 3 days", "Today", "Tomorrow", "2 days late": from `now` to `due`, in whole days. */
function whenText(due: Date, now: Date): { text: string; late: boolean } {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(due) - day(now)) / 86_400_000);
  if (days < 0) return { text: `${-days} ${days === -1 ? "day" : "days"} late`, late: true };
  return { text: days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`, late: false };
}

function WhenChip({ due, now }: { due: Date; now: Date }) {
  const w = whenText(due, now);
  return <span className={cx("shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold", w.late ? "bg-warning-bg text-warning" : "bg-surface-2 text-ink-2")}>{w.text}</span>;
}

/** Safe to spend today, big, with a ring for how much of the month's income is left. Opens This month. */
function SafeTile({ summary, loading, month, className }: { summary: MonthSummary; loading: boolean; month: string; className?: string }) {
  const s = useSafeToSpend();
  if (!s) return <Skeleton className={cx("h-[236px] rounded-[26px]", className)} />;
  const short = s.perDay <= 0;
  const over = !short && s.leftToday < 0;
  const amount = short ? 0 : over ? Math.ceil(-s.leftToday - 1e-9) : Math.floor(s.leftToday + 1e-9);
  const { income, spent, invested, left } = summary;
  const until = s.payday ? `until salary on ${shortDate(s.payday.date)}` : `until ${shortDate(s.until)}`;
  return (
    <Link to="/month" className={cx("hero flex flex-col rounded-[26px] p-5 transition-transform duration-150 active:scale-[0.99] sm:p-6", className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold tracking-[0.02em] text-on-hero-2">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            {short ? "Nothing safe to spend" : over ? "Over today's amount by" : "Safe to spend today"}
          </p>
          <Money
            value={amount}
            animate
            tone="inherit"
            className={cx("figure mt-2 block text-[44px] leading-none sm:text-[52px] lg:text-[64px]", over || short ? "text-hero-spent" : "text-on-hero")}
          />
          <p className="mt-3 text-[13px] leading-snug text-on-hero-2">
            {short ? (
              <>Bills due {until} take what's in your accounts.</>
            ) : (
              <>
                <strong className="font-semibold text-on-hero">{rupees(Math.floor(s.perDay))}</strong> a day ·{" "}
                {s.payday ? `${s.days} ${s.days === 1 ? "day" : "days"} to salary` : `until ${shortDate(s.until)}`}
              </>
            )}
          </p>
        </div>
        <IncomeRing left={left} income={income} loading={loading} />
      </div>

      <dl className="mt-auto grid grid-cols-4 gap-2 pt-5">
        {(
          [
            ["In", income, "bg-income"],
            ["Spent", spent, "bg-hero-spent"],
            ["Invested", invested, "bg-hero-invest"],
            ["Left", left, "bg-hero-gold"],
          ] as const
        ).map(([label, value, dot]) => (
          <div key={label} className="min-w-0">
            <dt className="flex items-center gap-1 text-[11.5px] font-medium text-on-hero-2">
              <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />
              {label}
            </dt>
            <dd className="figure mt-0.5 truncate text-[16px] text-on-hero lg:text-[20px]">{loading ? "…" : compactRupees(value)}</dd>
          </div>
        ))}
      </dl>
      <span className="sr-only">Open {month}</span>
    </Link>
  );
}

/** A ring for how much of the month's income is left, in the hero. */
function IncomeRing({ left, income, loading }: { left: number; income: number; loading: boolean }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const share = income > 0 ? Math.max(0, Math.min(1, left / income)) : 0;
  const label = loading ? "…" : income > 0 ? `${pct(Math.max(0, left), income)}%` : "–";
  return (
    <div className="flex shrink-0 flex-col items-center" role="img" aria-label={income > 0 ? `${label} of this month's income left` : "No income logged this month yet"}>
      <div className="relative h-[72px] w-[72px] lg:h-[108px] lg:w-[108px]">
        <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="36" cy="36" r={r} fill="none" strokeWidth="7" className="stroke-hero-track" />
          <circle
            cx="36"
            cy="36"
            r={r}
            fill="none"
            strokeWidth="7"
            strokeLinecap="round"
            className="stroke-hero-gold transition-[stroke-dasharray] duration-700 ease-out"
            strokeDasharray={`${share > 0 ? Math.max(0.5, share * c) : 0} ${c}`}
          />
        </svg>
        <span className="figure absolute inset-0 flex items-center justify-center text-[17px] text-on-hero lg:text-[24px]" aria-hidden="true">
          {label}
        </span>
      </div>
      <span className="mt-1.5 text-[11px] font-medium text-on-hero-2" aria-hidden="true">
        {income > 0 ? "income left" : "no income yet"}
      </span>
    </div>
  );
}

/** What's gone out this month, with a small bar for each day. Opens Entries. */
function SpentTile({ summary, entries, now, month }: { summary: MonthSummary; entries: Transaction[] | null; now: Date; month: string }) {
  const days = useMemo(() => (entries ? spendingByDay(entries, now) : null), [entries, now]);
  const today = days?.find((d) => d.today)?.amount ?? 0;
  return (
    <Link to="/entries" className={TILE}>
      <TileHead icon={TrendingUp} label="Spent" color="var(--chart-spent)" />
      {days === null ? (
        <Skeleton className="mt-4 h-14 w-full" />
      ) : (
        <>
          <p className="figure mt-1.5 truncate text-[24px] leading-none text-ink">{compactRupees(summary.spent)}</p>
          <p className="mt-1.5 truncate text-[12px] text-ink-3">in {month}</p>
          <DayBars days={days} />
          <p className="mt-1.5 truncate text-[11.5px] text-ink-3">
            Day to day · <span className="font-medium text-ink-2">{compactRupees(today)}</span> today
          </p>
        </>
      )}
    </Link>
  );
}

/** One thin bar a day for the month: days gone in the spending colour, today strongest, days to come as stubs. */
function DayBars({ days }: { days: SpendDay[] }) {
  const max = Math.max(1, ...days.map((d) => d.amount));
  const top = days.reduce((a, b) => (b.amount > a.amount ? b : a), days[0]);
  const label =
    top.amount > 0 ? `Day-to-day spending each day this month, bills left out. Most on the ${ordinal(top.day)}: ${rupees(top.amount)}.` : "No day-to-day spending this month yet.";
  return (
    <div className="mt-auto flex h-14 items-end gap-[2px] pt-3" role="img" aria-label={label}>
      {days.map((d) => (
        <span
          key={d.day}
          className={cx("min-w-0 flex-1 rounded-t-[2px]", d.future || d.amount === 0 ? "bg-line" : d.today ? "bg-chart-spent" : "bg-chart-spent opacity-45")}
          style={{ height: d.future || d.amount === 0 ? 2 : `${Math.max(8, (d.amount / max) * 100)}%` }}
        />
      ))}
    </div>
  );
}

/** Net worth, with a bar for cash against investments and what loans take off. Opens Wealth. */
function WorthTile({ cash, invested, owed, total }: { cash: number; invested: number; owed: number; total: number }) {
  const c = Math.max(0, cash);
  const i = Math.max(0, invested);
  const whole = Math.max(1, c + i);
  return (
    <Link to="/wealth" className={TILE}>
      <TileHead icon={PieChart} label="Net worth" color="var(--invest)" />
      <p className="figure mt-1.5 truncate text-[24px] leading-none text-ink">{compactRupees(total)}</p>
      <div className="mt-auto pt-3">
        <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" aria-hidden="true">
          {c > 0 && <span className="h-full rounded-full bg-accent" style={{ width: `${(c / whole) * 100}%` }} />}
          {i > 0 && <span className="h-full rounded-full bg-chart-invest" style={{ width: `${(i / whole) * 100}%` }} />}
        </div>
        <dl className="mt-2 space-y-0.5 text-[12px]">
          <WorthLine dot="bg-accent" label="Cash" value={cash} />
          <WorthLine dot="bg-chart-invest" label="Invested" value={invested} />
          {owed > 0 && <WorthLine label="Loans" value={-owed} />}
        </dl>
      </div>
    </Link>
  );
}

function WorthLine({ dot, label, value }: { dot?: string; label: string; value: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", dot ?? "border border-ink-3")} aria-hidden="true" />
      <dt className="min-w-0 flex-1 truncate text-ink-3">{label}</dt>
      <dd className="num shrink-0 font-medium text-ink-2">{compactRupees(value)}</dd>
    </div>
  );
}

/** The next payment still to make, and what's left to pay this month. Opens This month. */
function DueTile({ entries, now }: { entries: Transaction[] | null; now: Date }) {
  const bills = useAppStore((s) => s.bills);
  const list = useMemo(() => (entries ? upcomingPayments(bills, now, entries) : null), [bills, entries, now]);
  const next = list?.[0];
  const thisMonth = list?.filter((d) => d.due.getFullYear() < now.getFullYear() || (d.due.getFullYear() === now.getFullYear() && d.due.getMonth() <= now.getMonth())) ?? [];
  const toPay = thisMonth.reduce((s, d) => s + d.left, 0);
  return (
    <Link to="/month" className={TILE}>
      <TileHead icon={CalendarClock} label="Next due" color="var(--warning)" />
      {list === null ? (
        <Skeleton className="mt-4 h-14 w-full" />
      ) : !next ? (
        <div className="mt-3 flex flex-1 flex-col">
          <p className="flex items-center gap-1.5 text-[15px] font-semibold text-ink">
            <Check className="h-4 w-4 text-income" /> All paid
          </p>
          <p className="mt-1 text-[12px] text-ink-3">Nothing due in the next 30 days.</p>
        </div>
      ) : (
        <>
          <p className="mt-1.5 truncate text-[14px] font-semibold text-ink">{next.bill.name}</p>
          <p className="figure mt-1 truncate text-[22px] leading-none text-ink">{compactRupees(next.left > 0 ? next.left : next.amount)}</p>
          <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-3">
            <WhenChip due={next.due} now={now} />
            {toPay > 0 && <span className="truncate text-[12px] text-ink-3">{compactRupees(toPay)} this month</span>}
          </div>
        </>
      )}
    </Link>
  );
}

/** What subscriptions come to a month and which renews next. Opens Subscriptions. */
function SubscriptionsTile({ entries, now }: { entries: Transaction[] | null; now: Date }) {
  const bills = useAppStore((s) => s.bills);
  const view = useMemo(() => subscriptionsView(bills, entries ?? [], now), [bills, entries, now]);
  const next = view.active.find((r) => r.next);
  return (
    <Link to="/subscriptions" className={TILE}>
      <TileHead icon={Repeat} label="Subscriptions" color="#b56fd6" />
      {view.active.length === 0 ? (
        <div className="mt-3 flex flex-1 flex-col">
          <p className="text-[15px] font-semibold text-ink">None yet</p>
          <p className="mt-1 text-[12px] text-ink-3">Add Netflix, Spotify or your phone plan.</p>
        </div>
      ) : (
        <>
          <p className="mt-1.5 truncate leading-none">
            <span className="figure text-[24px] text-ink">{rupees(Math.round(view.monthly))}</span>
            <span className="text-[12px] font-medium text-ink-3"> /mo</span>
          </p>
          <p className="mt-1.5 truncate text-[12px] text-ink-3">
            {view.active.length} active{view.paused.length > 0 ? ` · ${view.paused.length} paused` : ""}
          </p>
          {next?.next && (
            <div className="mt-auto flex min-w-0 items-center gap-2 pt-3">
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink-2">{next.bill.name}</span>
              <WhenChip due={next.next.due} now={now} />
            </div>
          )}
        </>
      )}
    </Link>
  );
}

/** A donut of where this month's spending went, with the biggest few named. Opens This month. */
function WhereTile({ summary, loading, month, className }: { summary: MonthSummary; loading: boolean; month: string; className?: string }) {
  const custom = useAppStore((s) => s.categories);
  const slices = useMemo(() => spendingSlices(summary.spentBy), [summary.spentBy]);
  const colorOf = (s: Slice) => (s.other ? "var(--text-3)" : lookupCategory("expense", s.name, custom).color);
  return (
    <Link to="/month" className={cx(TILE, className)}>
      <TileHead icon={PieChart} label="Where it's going" color="var(--accent)" inline />
      {loading ? (
        <Skeleton className="mt-4 h-28 w-full" />
      ) : slices.length === 0 ? (
        <p className="mt-4 text-[13px] text-ink-3">Nothing spent in {month} yet.</p>
      ) : (
        <div className="mt-4 flex items-center gap-5">
          <Donut slices={slices} colorOf={colorOf} total={summary.spent} />
          <ul className="min-w-0 flex-1 space-y-2">
            {slices.map((s) => (
              <li key={s.name} className="flex items-center gap-2 text-[13px]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: colorOf(s) }} aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-ink">{s.name}</span>
                <span className="num shrink-0 text-[12px] text-ink-3">{Math.round(s.share * 100)}%</span>
                <span className="num w-[58px] shrink-0 text-right font-medium text-ink-2">{compactRupees(s.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Link>
  );
}

/** Slices round a ring with a small gap between each, the month's spending in the middle. */
function Donut({ slices, colorOf, total }: { slices: Slice[]; colorOf: (s: Slice) => string; total: number }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 2.2 : 0;
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((sum, s) => sum + s.share * c, 0));
  return (
    <div
      className="relative h-[112px] w-[112px] shrink-0"
      role="img"
      aria-label={`Spent ${rupees(total)}: ${slices.map((s) => `${s.name} ${Math.round(s.share * 100)}%`).join(", ")}`}
    >
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
        {slices.map((s, i) => (
          <circle
            key={s.name}
            cx="50"
            cy="50"
            r={r}
            fill="none"
            strokeWidth="13"
            stroke={colorOf(s)}
            strokeDasharray={`${Math.max(0.6, s.share * c - gap)} ${c}`}
            strokeDashoffset={-starts[i]}
          />
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center" aria-hidden="true">
        <span className="figure text-[17px] leading-none text-ink">{compactRupees(total)}</span>
        <span className="mt-1 text-[11px] text-ink-3">spent</span>
      </div>
    </div>
  );
}

/** Each account's balance, side by side; more scroll sideways. Tap one to check it. */
function AccountsTile({ accounts, onOpen, className }: { accounts: Account[]; onOpen: (a: Account) => void; className?: string }) {
  return (
    <section className={cx("min-w-0 rounded-[22px] border border-line bg-surface py-4 shadow-card sm:py-5", className)} aria-labelledby="home-accounts">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-5">
        <h2 id="home-accounts" className="text-[13px] font-semibold text-ink-2">
          Accounts
        </h2>
        <Link to="/wealth" className="flex items-center gap-0.5 text-[12.5px] font-medium text-ink-3 hover:text-ink">
          Wealth <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="no-scrollbar mt-3 flex gap-2.5 overflow-x-auto overscroll-x-contain px-4 sm:px-5">
        {accounts.map((a) => {
          const Icon = ACCOUNT_ICON[a.type] ?? Wallet;
          const color = a.color || "var(--accent)";
          const balance = a.balance ?? 0;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => onOpen(a)}
              className="flex w-[148px] shrink-0 flex-col rounded-2xl bg-surface-2 p-3 text-left transition-transform duration-150 active:scale-[0.97]"
            >
              <span className="flex items-center gap-2">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                  style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
                  aria-hidden="true"
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 truncate text-[13px] font-medium text-ink-2">{a.name}</span>
              </span>
              <Money value={balance} tone="inherit" className={cx("figure mt-2.5 truncate text-[19px] leading-none", balance < 0 ? "text-warning" : "text-ink")} />
              {a.backup && <span className="mt-1.5 truncate text-[11.5px] text-ink-3">Backup</span>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The latest few entries. Tap one to change it. */
function RecentTile({ entries, onOpen, className }: { entries: Transaction[] | null; onOpen: (t: Transaction) => void; className?: string }) {
  return (
    <section className={cx("min-w-0 rounded-[22px] border border-line bg-surface p-4 shadow-card sm:p-5", className)} aria-labelledby="home-recent">
      <div className="flex items-center justify-between gap-3">
        <h2 id="home-recent" className="text-[13px] font-semibold text-ink-2">
          Recent
        </h2>
        <Link to="/entries" className="flex items-center gap-0.5 text-[12.5px] font-medium text-ink-3 hover:text-ink">
          See all <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="mt-1">
        {entries === null ? (
          <SkeletonRows count={3} />
        ) : entries.length === 0 ? (
          <p className="py-5 text-center text-[13px] text-ink-3">Nothing logged this month yet.</p>
        ) : (
          <EntryList entries={entries.slice(0, 3)} onOpen={onOpen} />
        )}
      </div>
    </section>
  );
}

/** Ask My Money, with a question to try. */
function AskTile({ onAsk, now, className }: { onAsk: () => void; now: Date; className?: string }) {
  const idea = ASK_IDEAS[now.getDate() % ASK_IDEAS.length];
  return (
    <button
      type="button"
      onClick={onAsk}
      className={cx("group flex min-w-0 items-center gap-3.5 rounded-[22px] bg-accent-bg p-4 text-left transition-transform duration-150 active:scale-[0.98] sm:p-5", className)}
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-on-primary" aria-hidden="true">
        <Sparkles className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-ink">Ask My Money</span>
        <span className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">Try “{idea}”</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-accent transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
    </button>
  );
}
