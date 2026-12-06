import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Wallet, Briefcase, CalendarClock, Check, ArrowRight, ArrowDown, ArrowUp, ChevronDown, ChevronRight, Plus, Sparkles, Landmark, Smartphone, Banknote, CreditCard, type LucideIcon } from "lucide-react";
import { useAppStore, isCurrentMonth } from "../lib/store";
import { useMonthEntries, usePastMonthsEntries, useTopUpOutlooks } from "../lib/hooks";
import { TopUpChanceLine } from "../components/TopUpChance";
import { monthBounds, summarize, txnDate } from "../lib/entries";
import { billsForMonth, cycleDays, entryTypeForBill, isAutoDaily, isAutoPay, type BillInMonth } from "../lib/bills";
import type { Account, AccountType, Transaction } from "../lib/types";
import { AccountSheet } from "../components/AccountSheet";
import { NextMonths } from "../components/NextMonths";
import { markBillPaid } from "../lib/transactions";
import { categoriesFor, lookupCategory } from "../lib/categories";
import { budgetFor, daysLeftInMonth, spendingRows, type SpendingRow } from "../lib/budgetMath";
import { BudgetSheet, type BudgetTarget } from "../components/BudgetSheet";
import { MonthByMonth } from "../components/MonthByMonth";
import { MoneyIn, SummaryCard } from "../components/SummaryCard";
import { SafeToSpendHero } from "../components/SafeToSpend";
import { MonthSlide } from "../components/MonthSlide";
import { changeFrom, comparedSpending, comparisonFor, comparisonLabel, hasMoney, monthTotals } from "../lib/trendMath";
import { cardLimitLeft, netWorthParts } from "../lib/wealth";
import { compactRupees, exactRupees, monthLabel, ordinal, pct, rupees, shortDate } from "../lib/format";
import { MonthSwitcher, EntryList } from "../components/entries";
import { AccountForm } from "./settings/AccountForm";
import { CategoryIcon } from "../components/CategoryIcon";
import { AccountPicker, Button, Card, CardHeader, EmptyState, Money, ScreenSkeleton, Segmented, Sheet, SkeletonBars, SkeletonRows } from "../components/ui";
import { cx } from "../components/styles";

export default function MonthScreen() {
  const month = useAppStore((s) => s.month);
  const accounts = useAppStore((s) => s.accounts);
  const investments = useAppStore((s) => s.investments);
  const loans = useAppStore((s) => s.loans);
  const loaded = useAppStore((s) => s.loaded);
  const openEntry = useAppStore((s) => s.openEntry);
  const editEntry = useAppStore((s) => s.editEntry);
  const entries = useMonthEntries(month.year, month.month);
  const [addingAccount, setAddingAccount] = useState(false);
  const [checking, setChecking] = useState<Account | null>(null);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);

  const summary = useMemo(() => summarize(entries ?? []), [entries]);
  const past = usePastMonthsEntries(month.year, month.month, 5);
  // The last six months for the chart: this month's own entries, and the five before.
  const months = useMemo(() => {
    if (!past) return null;
    const { start, end } = monthBounds(month.year, month.month);
    const before = past.txns.filter((t) => {
      const d = txnDate(t);
      return d < start || d >= end;
    });
    return monthTotals([...(entries ?? []), ...before], month.year, month.month, 6);
  }, [past, entries, month.year, month.month]);
  // Each category against last month (up to the same day, for the month you're in).
  const compare = useMemo(() => {
    if (!past || past.loading) return null;
    const c = comparisonFor(month.year, month.month);
    return { before: comparedSpending(past.txns, c), label: comparisonLabel(c) };
  }, [past, month.year, month.month]);
  const worth = netWorthParts(accounts, investments, loans);
  const monthName = monthLabel(month.year, month.month).split(" ")[0];

  if (!loaded) return <ScreenSkeleton />;

  if (accounts.length === 0) {
    return (
      <>
        <Card className="mx-auto mt-6 max-w-md">
          <EmptyState
            icon={<Wallet className="h-5 w-5" />}
            title="Add your first account"
            body="Your bank account, UPI or cash. Then log your salary and what you spend, and this page shows your month."
            action={<Button variant="primary" onClick={() => setAddingAccount(true)}>Add account</Button>}
          />
        </Card>
        <AccountForm open={addingAccount} onClose={() => setAddingAccount(false)} />
      </>
    );
  }

  const noIncomeYet = entries !== null && summary.income === 0 && isCurrentMonth(month);
  // December shows this year in review; January, the one just gone.
  const today = new Date();
  const reviewYear = !isCurrentMonth(month) ? null : today.getMonth() === 11 ? today.getFullYear() : today.getMonth() === 0 ? today.getFullYear() - 1 : null;

  return (
    <div>
      <header className="mb-4 flex items-center justify-between gap-3">
        <MonthSwitcher />
      </header>

      <MonthSlide>
      {noIncomeYet && (
        <div className="mb-3 flex items-center gap-3 rounded-2xl bg-income-bg px-3.5 py-2.5">
          <Briefcase className="h-5 w-5 shrink-0 text-income" />
          <p className="flex-1 text-sm text-ink">Salary not logged for {monthName} yet.</p>
          <Button size="sm" variant="secondary" onClick={() => openEntry({ mode: "income", category: "Salary" })}>
            Log salary
          </Button>
        </div>
      )}

      {isCurrentMonth(month) ? (
        <SafeToSpendHero summary={summary} loading={entries === null} monthName={monthName} />
      ) : (
        <SummaryCard summary={summary} loading={entries === null} name={monthName} />
      )}

      <AccountGrid accounts={accounts} worth={worth.total} onOpen={setChecking} />

      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DueThisMonth entries={entries} />
        <WhereItWent summary={summary} compare={compare} loading={entries === null} />
        <Card>
          <CardHeader
            title="Recent entries"
            action={
              <Link to="/entries" className="flex items-center gap-1 text-[13px] font-medium text-ink-2 hover:text-ink">
                See all <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {entries === null ? (
            <SkeletonRows count={4} />
          ) : entries.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-3">Nothing logged in {monthName} yet.</p>
          ) : (
            <EntryList entries={entries.slice(0, RECENT)} onOpen={editEntry} />
          )}
        </Card>
        <Trends
          months={months}
          monthsLoading={!!past?.loading || entries === null}
          entries={entries}
          summary={summary}
          reviewYear={reviewYear}
        />
      </div>

      </MonthSlide>

      <AccountSheet account={checking} onClose={() => setChecking(null)} onEdit={setEditingAccount} />
      <AccountForm open={!!editingAccount} onClose={() => setEditingAccount(null)} account={editingAccount} />
    </div>
  );
}

/** Entries shown under Recent entries. */
const RECENT = 4;

/** Accounts that fit on a phone without scrolling: two rows of two. */
const ACCOUNTS_FIT = 4;

const ACCOUNT_ICON: Record<AccountType, LucideIcon> = {
  bank: Landmark,
  upi: Smartphone,
  wallet: Wallet,
  cash: Banknote,
  credit: CreditCard,
};

/**
 * Each account's balance in two rows, with net worth beside the heading; tap
 * one (say the PhonePe wallet) to check it. Up to four sit two by two; more
 * scroll sideways, the next one peeking in. Swipes here never change month.
 */
function AccountGrid({ accounts, worth, onOpen }: { accounts: Account[]; worth: number; onOpen: (a: Account) => void }) {
  const outlooks = useTopUpOutlooks();
  const many = accounts.length > ACCOUNTS_FIT;
  return (
    <section className="mt-5" aria-labelledby="accounts-title" data-no-swipe>
      <div className="mb-2 flex items-center justify-between gap-3 px-0.5">
        <h2 id="accounts-title" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
          Accounts
        </h2>
        <Link to="/wealth" className="flex items-center gap-1 text-[13px] text-ink-2 hover:text-ink">
          Net worth <Money value={worth} className="font-semibold text-ink" />
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div
        className={cx(
          "grid gap-2",
          many
            ? "no-scrollbar snap-x snap-mandatory auto-cols-[calc(50%-1.75rem)] grid-flow-col grid-rows-2 overflow-x-auto sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-3 sm:grid-rows-none sm:overflow-visible lg:grid-cols-4"
            : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
        )}
      >
        {accounts.map((a) => {
          const Icon = ACCOUNT_ICON[a.type] ?? Wallet;
          const color = a.color || "var(--text-3)";
          const left = cardLimitLeft(a);
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => onOpen(a)}
              className="min-w-0 snap-start rounded-2xl border border-line bg-surface p-3 text-left shadow-card transition-[border-color,transform] duration-150 hover:border-line-strong active:scale-[0.98]"
            >
              <span className="flex items-center gap-2">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                  style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}
                  aria-hidden="true"
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="truncate text-[12.5px] font-medium text-ink-2">{a.name}</span>
              </span>
              <Money value={a.balance} exact animate tone={a.balance < 0 ? "expense" : "neutral"} className="figure mt-2 block truncate text-[18px] leading-tight" />
              {left !== null && (
                <span className="mt-0.5 block truncate text-[12px] text-ink-3">
                  <Money value={left} exact /> left
                </span>
              )}
              {outlooks?.filter((o) => o.wallet.id === a.id).map((o) => <TopUpChanceLine key={o.wallet.id} o={o} />)}
            </button>
          );
        })}
      </div>
    </section>
  );
}

type TrendTab = "months" | "forecast" | "in";

/**
 * The charts, one at a time: the last six months side by side, where the
 * balance is heading, and where the money came from and went into.
 */
function Trends({
  months,
  monthsLoading,
  entries,
  summary,
  reviewYear,
}: {
  months: ReturnType<typeof monthTotals> | null;
  monthsLoading: boolean;
  entries: Transaction[] | null;
  summary: ReturnType<typeof summarize>;
  reviewYear: number | null;
}) {
  const month = useAppStore((s) => s.month);
  const tabs: { value: TrendTab; label: string }[] = [];
  if (months && months.filter(hasMoney).length >= 2) tabs.push({ value: "months", label: "Months" });
  if (isCurrentMonth(month)) tabs.push({ value: "forecast", label: "Forecast" });
  tabs.push({ value: "in", label: "Money in" });
  const [tab, setTab] = useState<TrendTab>("months");
  const shown = tabs.some((t) => t.value === tab) ? tab : tabs[0].value;
  const year = reviewYear ?? month.year;

  return (
    <section aria-labelledby="trends-title">
      <div className="mb-2 flex items-center justify-between gap-3 px-0.5">
        <h2 id="trends-title" className="text-[16px] font-semibold tracking-[-0.01em] text-ink">
          Trends
        </h2>
        <Link to={`/year/${year}`} className="flex items-center gap-1 text-[13px] font-medium text-ink-2 hover:text-ink">
          {reviewYear !== null && <Sparkles className="h-3.5 w-3.5 text-accent" />}
          {reviewYear !== null ? `Your ${year} in review` : `See ${year}`}
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {tabs.length > 1 && (
        <div className="mb-3" data-no-swipe>
          <Segmented size="sm" options={tabs} value={shown} onChange={setTab} />
        </div>
      )}
      <div key={shown} className="animate-fade">
        {shown === "months" && months && (
          <MonthByMonth key={`${month.year}-${month.month}`} months={months} loading={monthsLoading} />
        )}
        {shown === "forecast" && <NextMonths entries={entries} />}
        {shown === "in" && <MoneyIn summary={summary} loading={entries === null} />}
      </div>
    </section>
  );
}

/**
 * Spending by category, biggest first. A category with a budget shows what's
 * left of it (amber from 85%, red when over); tap any category to set one.
 */
/** Spending in the period compared with (see lib/trendMath), and what to call it. */
type Compare = { before: Map<string, number>; label: string } | null;

function WhereItWent({ summary, compare, loading }: { summary: ReturnType<typeof summarize>; compare: Compare; loading: boolean }) {
  const custom = useAppStore((s) => s.categories);
  const budgets = useAppStore((s) => s.budgets);
  const month = useAppStore((s) => s.month);
  const [editing, setEditing] = useState<BudgetTarget>(null);
  const { rows, rest } = spendingRows(summary.spentBy, budgets);
  // Bars without a budget compare with each other; a budget's bar fills towards its limit.
  const max = Math.max(...rows.filter((r) => !r.line).map((r) => r.amount), rest, 1);
  const daysLeft = daysLeftInMonth(month.year, month.month);
  const monthName = monthLabel(month.year, month.month).split(" ")[0];
  const canAdd = categoriesFor("expense", custom).some((c) => !budgetFor(budgets, c.name));
  const [showAll, setShowAll] = useState(false);
  const pinned = (r: SpendingRow, i: number) => i < TOP_SPENDING || r.line?.status === "over" || r.line?.status === "near";
  const foldable = rows.filter((r, i) => !pinned(r, i)).length + (rest > 0 ? 1 : 0) > 1;
  const shownRows = showAll || !foldable ? rows : rows.filter(pinned);

  return (
    <Card>
      <CardHeader
        title="Where it went"
        sub={summary.spent > 0 ? `${rupees(summary.spent)} spent${compare ? ` · compared with ${compare.label}` : ""}` : undefined}
        action={
          canAdd ? (
            <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ category: null })}>
              Budget
            </Button>
          ) : undefined
        }
      />
      {loading ? (
        <SkeletonBars count={4} />
      ) : rows.length === 0 && rest === 0 ? (
        <p className="py-6 text-center text-sm text-ink-3">No spending logged.</p>
      ) : (
        <ul className="-mx-2 flex flex-col gap-0.5">
          {shownRows.map((r) => (
            <SpendingItem
              key={r.name}
              row={r}
              max={max}
              total={summary.spent}
              daysLeft={daysLeft}
              change={compare ? changeFrom(compare.before, r.name, r.amount) : 0}
              compareLabel={compare?.label ?? ""}
              onOpen={() => setEditing({ category: r.name })}
            />
          ))}
          {rest > 0 && (showAll || !foldable) && (
            <li className="px-2 py-1.5">
              <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true">•</span>
                  <span className="truncate text-ink">Everything else</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-[12px] text-ink-3">{pct(rest, summary.spent)}%</span>
                  <Money value={rest} className="font-medium" />
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div className="animate-grow-x h-full rounded-full bg-ink-3" style={{ width: `${(rest / max) * 100}%` }} />
              </div>
            </li>
          )}
        </ul>
      )}
      {foldable && !loading && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
          className="mt-2 flex w-full items-center justify-center gap-1 rounded-full bg-surface-2 py-2 text-[13px] font-semibold text-ink-2 transition-[background-color,transform] duration-150 hover:bg-surface-3 active:scale-[0.99]"
        >
          {showAll ? "Show less" : `Show all ${rows.length + (rest > 0 ? 1 : 0)}`}
          <ChevronDown className={cx("h-4 w-4 transition-transform", showAll && "rotate-180")} />
        </button>
      )}
      {rows.length > 0 && budgets.length === 0 && <p className="mt-3 text-[13px] text-ink-3">Tap a category to give it a monthly budget.</p>}
      <BudgetSheet target={editing} spentBy={summary.spentBy} monthName={monthName} onClose={() => setEditing(null)} />
    </Card>
  );
}

function SpendingItem({
  row,
  max,
  total,
  daysLeft,
  change,
  compareLabel,
  onOpen,
}: {
  row: SpendingRow;
  max: number;
  total: number;
  daysLeft: number | null;
  /** More (+) or less (−) than in the period compared with; 0 to show nothing. */
  change: number;
  compareLabel: string;
  onOpen: () => void;
}) {
  const custom = useAppStore((s) => s.categories);
  const look = lookupCategory("expense", row.name, custom);
  const line = row.line;
  const width = line ? Math.min(100, (row.amount / line.limit) * 100) : (row.amount / max) * 100;
  const status = !line
    ? null
    : line.status === "over"
      ? `${rupees(-line.left)} over the ${rupees(line.limit)} budget`
      : `${rupees(line.left)} left of ${rupees(line.limit)}${daysLeft ? ` · ${daysLeft} ${daysLeft === 1 ? "day" : "days"} to go` : ""}`;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={
          (line ? `${row.name}: ${status}` : `${row.name}: ${rupees(row.amount)}`) +
          (change ? `, ${rupees(Math.abs(change))} ${change > 0 ? "more" : "less"} than ${compareLabel}` : "") +
          (line ? ". Change the budget" : ". Set a budget")
        }
        className="flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-[background-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.985] active:bg-surface-2"
      >
        <CategoryIcon {...look} size="md" />
        <span className="min-w-0 flex-1">
          <span className="mb-1 flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 truncate text-ink">{row.name}</span>
            <span className="flex items-center gap-2">
              {change !== 0 && (
                <span className="flex items-center text-[12px] font-medium text-ink-2" aria-hidden="true">
                  {change > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                  {compactRupees(Math.round(Math.abs(change)))}
                </span>
              )}
              {!line && <span className="text-[12px] text-ink-3">{pct(row.amount, total)}%</span>}
              <Money value={row.amount} className="font-medium" />
            </span>
          </span>
          <span className="block h-1.5 overflow-hidden rounded-full bg-surface-2">
            <span
              className={cx("animate-grow-x block h-full rounded-full", line?.status === "over" && "bg-danger", line?.status === "near" && "bg-warning")}
              style={{ width: `${width}%`, background: !line || line.status === "ok" ? look.color : undefined }}
            />
          </span>
          {status && (
            <span
              className={cx(
                "mt-1 block text-[12px]",
                line?.status === "over" ? "font-semibold text-danger" : line?.status === "near" ? "font-semibold text-warning" : "text-ink-3",
              )}
            >
              {status}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** How many unpaid payments "Due this month" shows before folding the rest. */
const FIRST_DUE = 3;
/** Spending categories shown before "Show all". */
const TOP_SPENDING = 4;

function DueThisMonth({ entries }: { entries: Transaction[] | null }) {
  const month = useAppStore((s) => s.month);
  const bills = useAppStore((s) => s.bills);
  const accounts = useAppStore((s) => s.accounts);
  // With the month's entries, each row knows what's been paid toward it: a
  // paid row shows what was actually paid (the EMI may have gone up since),
  // and a part-spent plan like petrol shows only what's left.
  const due = useMemo(
    () => billsForMonth(bills, month.year, month.month, undefined, entries ?? []),
    [bills, month, entries],
  );
  const [paying, setPaying] = useState<BillInMonth | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const pay = async (item: BillInMonth, accountId?: string) => {
    const acc = accounts.find((a) => a.id === (accountId ?? item.bill.accountId));
    if (!acc) return setPaying(item);
    setBusyId(item.bill.id);
    setError("");
    try {
      await markBillPaid(item.bill, acc, item.due, item.spent > 0 ? item.left : undefined);
      setPaying(null);
      useAppStore.getState().showToast("Marked paid");
    } catch (e) {
      console.error("Mark paid failed", e);
      setError("Couldn't mark it paid. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const unpaidTotal = due.reduce((s, d) => s + d.left, 0);
  const cash = accounts.reduce((s, a) => s + (a.balance ?? 0), 0);

  // Keep the card short: the next few payments to make, the rest folded away.
  // `due` lists unpaid first (overdue, then soonest), paid last.
  const [showAll, setShowAll] = useState(false);
  const [showPaid, setShowPaid] = useState(false);
  const unpaid = due.filter((d) => !d.paid);
  const paid = due.filter((d) => d.paid);
  const folds = unpaid.length > FIRST_DUE + 1; // never fold away just one
  const hidden = folds ? unpaid.slice(FIRST_DUE) : [];
  const shown = showAll || !folds ? unpaid : unpaid.slice(0, FIRST_DUE);
  const hiddenTotal = hidden.reduce((s, d) => s + d.left, 0);
  const paidTotal = paid.reduce((s, d) => s + (d.spent || d.amount), 0);

  // Pays itself on its due date (logged by useAutoPayments), unless it was
  // already overdue when that was turned on.
  const autoPays = (item: BillInMonth) => isAutoPay(item.bill) && !item.overdue;

  const row = (item: BillInMonth) => (
    <li key={item.bill.id} className="flex items-center gap-3 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">{item.bill.name}</span>
        <span className={cx("block text-[13px]", item.overdue ? "text-warning" : "text-ink-3")}>
          {item.bill.frequency === "daily"
            ? `${rupees(item.bill.amount)} every day${
                item.paid ? " · Paid" : isAutoDaily(item.bill) ? ` · auto from ${item.bill.accountName || "its account"}` : " · log at month end"
              }`
            : item.paid
            ? "Paid"
            : item.overdue
            ? `Was due ${shortDate(item.due)}`
            : item.bill.frequency === "days" || item.bill.frequency === "once"
            ? `Due ${shortDate(item.due)}`
            : `Due ${ordinal(item.due.getDate())}`}
          {item.bill.frequency === "days"
            ? ` · every ${cycleDays(item.bill)} days`
            : item.bill.frequency === "once"
            ? " · one-time"
            : item.bill.frequency !== "monthly" && item.bill.frequency !== "daily" && ` · ${item.bill.frequency}`}
          {!item.paid && autoPays(item) && ` · auto from ${item.bill.accountName || "its account"}`}
        </span>
        {!item.paid && item.spent > 0 && (
          <span className="block text-[13px] text-ink-3">
            {exactRupees(item.spent)} of {rupees(item.amount)} {entryTypeForBill(item.bill) === "invest" ? "invested" : "spent"} ·{" "}
            {exactRupees(item.left)} left
          </span>
        )}
      </span>
      <Money
        value={item.paid ? item.spent || item.amount : item.left}
        className={cx("shrink-0 text-sm font-semibold", item.paid && "text-ink-3")}
      />
      {item.paid ? (
        <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-income-bg px-3 text-[13px] font-medium text-income">
          <Check className="h-3.5 w-3.5" /> Paid
        </span>
      ) : isAutoDaily(item.bill) || autoPays(item) ? (
        // Logged by itself (see useDailyPayments / useAutoPayments), so nothing to tap.
        <span className="inline-flex h-8 shrink-0 items-center rounded-full bg-surface-2 px-3 text-[13px] font-medium text-ink-2">
          Auto
        </span>
      ) : (
        <Button size="sm" onClick={() => void pay(item)} loading={busyId === item.bill.id}>
          Mark paid
        </Button>
      )}
    </li>
  );

  return (
    <Card>
      <CardHeader
        title="Due this month"
        sub={
          due.length
            ? unpaidTotal > 0
              ? isCurrentMonth(month)
                ? `${rupees(unpaidTotal)} to pay · ${cash - unpaidTotal < 0 ? `${rupees(unpaidTotal - cash)} short` : `${rupees(cash - unpaidTotal)} left after`}`
                : `${rupees(unpaidTotal)} still to pay`
              : "All paid"
            : undefined
        }
        action={
          <Link to="/settings#recurring" className="text-[13px] font-medium text-ink-2 hover:text-ink">
            Manage
          </Link>
        }
      />
      {error && <p className="mb-2 text-[13px] text-danger">{error}</p>}
      {due.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-5 w-5" />}
          title="No recurring payments"
          body="Add EMIs, SIPs, rent or insurance in Settings. An entry you date ahead, or set to repeat, shows here too."
        />
      ) : (
        <>
          {shown.length > 0 && <ul className="divide-y divide-line">{shown.map(row)}</ul>}

          {folds && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
              className="mt-2 flex w-full items-center gap-3 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-left text-[14px] font-semibold text-ink transition-colors hover:bg-surface-3"
            >
              <span className="flex-1">{showAll ? "Show less" : `${hidden.length} more to pay`}</span>
              {!showAll && <Money value={hiddenTotal} exact className="shrink-0 text-ink-2" />}
              <ChevronDown className={cx("h-4 w-4 shrink-0 text-ink-3 transition-transform", showAll && "rotate-180")} />
            </button>
          )}

          {paid.length > 0 && (
            <div className={cx(shown.length > 0 && "mt-2 border-t border-line")}>
              <button
                type="button"
                aria-expanded={showPaid}
                onClick={() => setShowPaid((v) => !v)}
                className="flex w-full items-center gap-3 py-3 text-left"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-income-bg text-income">
                  <Check className="h-3.5 w-3.5" />
                </span>
                <span className="flex-1 text-[14px] font-semibold text-ink">{paid.length} paid</span>
                <Money value={paidTotal} exact className="shrink-0 text-[14px] font-semibold text-ink-3" />
                <ChevronDown className={cx("h-4 w-4 shrink-0 text-ink-3 transition-transform", showPaid && "rotate-180")} />
              </button>
              {showPaid && <ul className="divide-y divide-line border-t border-line">{paid.map(row)}</ul>}
            </div>
          )}
        </>
      )}


      <Sheet open={!!paying} onClose={() => setPaying(null)} title="Paid from which account?">
        {paying && (
          <>
            <p className="mb-3 text-sm text-ink-2">
              {paying.bill.name} · {rupees(paying.spent > 0 ? paying.left : paying.amount)}. It'll be remembered for next time.
            </p>
            <AccountPicker accounts={accounts} value="" onChange={(id) => void pay(paying, id)} />
          </>
        )}
      </Sheet>
    </Card>
  );
}
