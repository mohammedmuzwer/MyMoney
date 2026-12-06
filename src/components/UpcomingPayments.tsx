import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarClock } from "lucide-react";
import { useAppStore } from "../lib/store";
import { cycleDays, entryTypeForBill, isAutoDaily, isAutoPay, payableNow, UPCOMING_DAYS, type BillInMonth } from "../lib/bills";
import { lookupCategory } from "../lib/categories";
import { dayLabel, toDateInput } from "../lib/entries";
import { rupees, shortDate } from "../lib/format";
import type { UpcomingBill } from "../lib/types";
import { BillForm } from "../screens/settings/BillForm";
import { CategoryIcon } from "./CategoryIcon";
import { useMarkPaid } from "./MarkPaid";
import { Button, EmptyState, Money, SkeletonRows } from "./ui";
import { cx } from "./styles";

/** "One-time", "Monthly", "Every 90 days", "₹60 every day". */
const howOften = (b: UpcomingBill) =>
  b.frequency === "once"
    ? "One-time"
    : b.frequency === "daily"
      ? `${rupees(b.amount)} every day`
      : b.frequency === "days"
        ? `Every ${cycleDays(b)} days`
        : b.frequency === "quarterly"
          ? "Every 3 months"
          : b.frequency === "yearly"
            ? "Yearly"
            : "Monthly";

/** The day heading a payment sits under: anything late together at the top. */
const groupOf = (d: BillInMonth, now: Date) => {
  if (d.overdue) return { key: "overdue", label: "Overdue" };
  const key = toDateInput(d.due);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { key, label: key === toDateInput(tomorrow) ? "Tomorrow" : dayLabel(d.due, now) };
};

/**
 * Entries → Upcoming: what's still to pay, soonest first. Overdue ones, the
 * rest of this month, recurring payments in the next 30 days and one-time
 * payments however far ahead (an entry dated ahead waits here). Mark one
 * paid to log it; tap it to change or delete it.
 */
export function UpcomingPayments({
  items,
  search,
  accountId,
  label,
  onClearFilters,
}: {
  items: BillInMonth[] | null;
  search: string;
  accountId: string;
  label: string;
  onClearFilters: () => void;
}) {
  const custom = useAppStore((s) => s.categories);
  const openEntry = useAppStore((s) => s.openEntry);
  const { pay, busyId, error, sheet } = useMarkPaid();
  const [editing, setEditing] = useState<UpcomingBill | null>(null);

  if (items === null) return <SkeletonRows count={5} />;

  const now = new Date();
  const q = search.trim().toLowerCase();
  const filtered = !!q || !!accountId || !!label;
  const shown = items.filter(
    (d) =>
      (!accountId || d.bill.accountId === accountId) &&
      (!label || (d.bill.labels ?? []).includes(label)) &&
      (!q || [d.bill.name, d.bill.category, d.bill.accountName, ...(d.bill.labels ?? [])].some((s) => s?.toLowerCase().includes(q))),
  );
  const total = shown.reduce((s, d) => s + d.left, 0);
  const late = shown.filter((d) => d.overdue).reduce((s, d) => s + d.left, 0);

  const groups: { key: string; label: string; list: BillInMonth[] }[] = [];
  for (const d of shown) {
    const g = groupOf(d, now);
    const last = groups[groups.length - 1];
    if (last?.key === g.key) last.list.push(d);
    else groups.push({ ...g, list: [d] });
  }

  const row = (d: BillInMonth) => {
    const b = d.bill;
    const type = entryTypeForBill(b);
    const cat = lookupCategory(type === "invest" ? "invest" : type === "emi" ? "bill" : "expense", b.category, custom);
    const auto = isAutoDaily(b) || (isAutoPay(b) && !d.overdue);
    const sub = [
      d.overdue ? `Was due ${shortDate(d.due)}` : null,
      howOften(b),
      b.accountName || null,
      auto ? "pays itself" : null,
    ].filter(Boolean);
    return (
      <li key={`${b.id}-${toDateInput(d.due)}`} className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setEditing(b)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-1 py-3 text-left transition-[background-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.985] active:bg-surface-2"
        >
          <CategoryIcon name={cat.name} emoji={cat.emoji} color={cat.color} size="xl" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium text-ink">{b.name}</span>
            <span className={cx("block truncate text-[13px]", d.overdue ? "text-warning" : "text-ink-3")}>{sub.join(" · ")}</span>
          </span>
        </button>
        <span className="flex shrink-0 flex-col items-end gap-1 py-2 pr-1">
          <Money value={d.left} sign="−" tone={type === "invest" ? "invest" : "expense"} className="text-[15px] font-semibold" />
          {auto ? (
            <span className="inline-flex h-7 items-center rounded-full bg-surface-2 px-2.5 text-[12px] font-medium text-ink-2">Auto</span>
          ) : payableNow(d, now) ? (
            <button
              type="button"
              onClick={() => void pay(d)}
              disabled={busyId === b.id}
              className="inline-flex h-7 items-center rounded-full border border-line-strong px-2.5 text-[12px] font-semibold text-ink transition-colors hover:bg-surface-2 active:bg-surface-2 disabled:opacity-50"
            >
              {busyId === b.id ? "Saving…" : "Mark paid"}
            </button>
          ) : null}
        </span>
      </li>
    );
  };

  return (
    <>
      {shown.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-5 w-5" />}
          title={filtered ? "No payments match" : `Nothing due in the next ${UPCOMING_DAYS} days`}
          body={
            filtered
              ? "Try another filter or search."
              : "Bills, EMIs and SIPs coming up, and anything you log with a date still to come, show here."
          }
          action={
            filtered ? (
              <Button onClick={onClearFilters}>Clear filters</Button>
            ) : (
              <Button variant="primary" onClick={() => openEntry()}>Add entry</Button>
            )
          }
        />
      ) : (
        <>
          <div className="mb-2 grid grid-cols-3 gap-2 rounded-2xl bg-surface-2 px-3.5 py-3">
            <span className="min-w-0">
              <span className="block text-[12px] font-medium text-ink-3">To pay</span>
              <Money value={total} tone="expense" className="block truncate text-[16px] font-semibold" />
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] font-medium text-ink-3">Overdue</span>
              <Money value={late} tone={late > 0 ? "inherit" : "muted"} className={cx("block truncate text-[16px] font-semibold", late > 0 && "text-warning")} />
            </span>
            <span className="min-w-0 text-right">
              <span className="block text-[12px] font-medium text-ink-3">{filtered ? "Matching" : "Payments"}</span>
              <span className="num block text-[16px] font-semibold text-ink">{shown.length}</span>
            </span>
          </div>
          {error && <p className="mb-2 text-[13px] text-danger">{error}</p>}
          <div className="flex flex-col gap-2">
            {groups.map((g) => (
              <div key={g.key}>
                <div
                  className={cx(
                    "sticky top-[calc(env(safe-area-inset-top)+48px)] z-10 -mx-[18px] mb-0.5 flex items-center justify-between bg-surface px-[22px] py-2 text-[11px] font-bold uppercase tracking-[0.08em] sm:-mx-6 sm:px-7 lg:top-0",
                    g.key === "overdue" ? "text-warning" : "text-ink-3",
                  )}
                >
                  <span>{g.label}</span>
                  <Money value={g.list.reduce((s, d) => s + d.left, 0)} tone="muted" className="text-[12px] font-semibold normal-case tracking-normal" />
                </div>
                <ul className="divide-y divide-line">{g.list.map(row)}</ul>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="mt-4 border-t border-line pt-3 text-center text-[13px] text-ink-3">
        Recurring payments for the next {UPCOMING_DAYS} days.{" "}
        <Link to="/settings#recurring" className="font-semibold text-ink-2 hover:text-ink">
          Manage them
        </Link>
      </p>
      {sheet}
      <BillForm open={!!editing} onClose={() => setEditing(null)} bill={editing} />
    </>
  );
}
