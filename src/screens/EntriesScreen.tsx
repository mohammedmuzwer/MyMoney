import { useMemo, useState } from "react";
import { CalendarClock, Search, ListChecks, SlidersHorizontal, X } from "lucide-react";
import { useAppStore } from "../lib/store";
import { useMonthEntries, useUpcomingPayments } from "../lib/hooks";
import { UPCOMING_DAYS } from "../lib/bills";
import { isIncome, isInvestment, isSpending, isWithdrawal } from "../lib/entries";
import { monthLabel } from "../lib/format";
import type { Transaction } from "../lib/types";
import { MonthSwitcher, EntryList } from "../components/entries";
import { MonthSlide } from "../components/MonthSlide";
import { UpcomingPayments } from "../components/UpcomingPayments";
import { Button, Card, Chip, EmptyState, Money, PageHeader, SkeletonRows } from "../components/ui";
import { inputClass, cx } from "../components/styles";

/** "upcoming" isn't logged entries: it's what's still to pay. */
type Kind = "all" | "upcoming" | "income" | "spent" | "invested" | "transfer";

const KINDS: { value: Kind; label: string }[] = [
  { value: "all", label: "All" },
  { value: "upcoming", label: "Upcoming" },
  { value: "spent", label: "Spent" },
  { value: "income", label: "Income" },
  { value: "invested", label: "Invested" },
  { value: "transfer", label: "Transfers" },
];

const matchesKind = (t: Transaction, k: Kind) =>
  k === "all" ||
  (k === "income" && isIncome(t)) ||
  (k === "spent" && isSpending(t)) ||
  (k === "invested" && (isInvestment(t) || isWithdrawal(t))) ||
  (k === "transfer" && t.type === "transfer");

export default function EntriesScreen() {
  const month = useAppStore((s) => s.month);
  const accounts = useAppStore((s) => s.accounts);
  const labels = useAppStore((s) => s.labels);
  const editEntry = useAppStore((s) => s.editEntry);
  const openEntry = useAppStore((s) => s.openEntry);
  const entries = useMonthEntries(month.year, month.month);
  const upcoming = useUpcomingPayments();

  const [kind, setKind] = useState<Kind>("all");
  const [search, setSearch] = useState("");
  const [accountId, setAccountId] = useState("");
  const [label, setLabel] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (entries ?? []).filter(
      (t) =>
        matchesKind(t, kind) &&
        (!accountId || t.accountId === accountId || t.toAccountId === accountId) &&
        (!label || (t.labels ?? []).includes(label)) &&
        (!q ||
          [t.note, t.category, t.accountName, t.toAccountName, ...(t.labels ?? [])]
            .filter(Boolean)
            .some((s) => s!.toLowerCase().includes(q))),
    );
  }, [entries, kind, search, accountId, label]);

  const totals = useMemo(
    () => ({
      in: shown.filter(isIncome).reduce((s, t) => s + t.amount, 0),
      out: shown.filter((t) => isSpending(t) || isInvestment(t)).reduce((s, t) => s + t.amount, 0),
    }),
    [shown],
  );
  const filtered = kind !== "all" || !!search.trim() || !!accountId || !!label;
  const ahead = kind === "upcoming";
  const narrowed = Number(!!accountId) + Number(!!label);
  const account = accounts.find((a) => a.id === accountId);
  const labelColor = labels.find((l) => l.name === label)?.color;
  const clearFilters = () => {
    setSearch("");
    setAccountId("");
    setLabel("");
  };
  const clearAll = () => {
    setKind("all");
    clearFilters();
  };

  return (
    <div>
      <PageHeader title="Entries">
        {/* Upcoming isn't one month: it's from today on. */}
        {ahead ? <span className="py-2.5 text-[15px] font-medium text-ink-2">Next {UPCOMING_DAYS} days</span> : <MonthSwitcher />}
      </PageHeader>

      {/* Search, with the account and label filters one tap away */}
      <div className="mb-3 flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={ahead ? "Search upcoming" : "Search entries"}
            aria-label={ahead ? "Search upcoming payments" : "Search entries"}
            className={cx(inputClass, "pl-10 pr-10 [&::-webkit-search-cancel-button]:hidden")}
          />
          {search && (
            <button
              type="button"
              aria-label="Clear the search"
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
          aria-label={narrowed ? `Filters, ${narrowed} on` : "Filters"}
          className={cx(
            "relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border transition-colors",
            showFilters ? "border-primary bg-primary text-on-primary" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
          )}
        >
          <SlidersHorizontal className="h-[18px] w-[18px]" />
          {narrowed > 0 && !showFilters && (
            <span className="animate-pop absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-on-primary">
              {narrowed}
            </span>
          )}
        </button>
      </div>

      {showFilters && (
        <div className="animate-fade mb-3 flex flex-col gap-3 rounded-2xl border border-line bg-surface p-3.5">
          <div>
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-3">Account</p>
            <div className="no-scrollbar -mx-3.5 flex gap-2 overflow-x-auto px-3.5" data-no-swipe>
              <Chip active={!accountId} onClick={() => setAccountId("")}>All</Chip>
              {accounts.map((a) => (
                <Chip key={a.id} active={accountId === a.id} color={a.color} onClick={() => setAccountId(accountId === a.id ? "" : a.id)}>
                  {a.name}
                </Chip>
              ))}
            </div>
          </div>
          {labels.length > 0 && (
            <div>
              <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-3">Label</p>
              <div className="no-scrollbar -mx-3.5 flex gap-2 overflow-x-auto px-3.5" data-no-swipe>
                <Chip active={!label} onClick={() => setLabel("")}>All</Chip>
                {labels.map((l) => (
                  <Chip key={l.id} active={label === l.name} color={l.color} onClick={() => setLabel(label === l.name ? "" : l.name)}>
                    {l.name}
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0" data-no-swipe>
        {KINDS.map((k) => (
          <Chip key={k.value} active={kind === k.value} onClick={() => setKind(k.value)}>
            {k.value === "upcoming" && <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />}
            {k.label}
            {k.value === "upcoming" && !!upcoming?.length && <span className="opacity-60">{upcoming.length}</span>}
          </Chip>
        ))}
      </div>

      {/* With the filters folded away, what they're set to, each one tap to clear. */}
      {!showFilters && (account || label) && (
        <div className="-mt-1 mb-4 flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-ink-3">Only</span>
          {account && (
            <button type="button" onClick={() => setAccountId("")} aria-label={`Show every account, not just ${account.name}`} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent-bg pl-3 pr-2 text-[13px] font-semibold text-accent">
              <span className="h-2 w-2 rounded-full" style={{ background: account.color }} />
              {account.name}
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          {label && (
            <button type="button" onClick={() => setLabel("")} aria-label={`Show every label, not just ${label}`} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent-bg pl-3 pr-2 text-[13px] font-semibold text-accent">
              {labelColor && <span className="h-2 w-2 rounded-full" style={{ background: labelColor }} />}
              {label}
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {ahead ? (
        <Card>
          <UpcomingPayments items={upcoming} search={search} accountId={accountId} label={label} onClearFilters={clearFilters} />
        </Card>
      ) : (
      <MonthSlide>
      <Card>
        {entries === null ? (
          <SkeletonRows count={6} />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<ListChecks className="h-5 w-5" />}
            title={filtered ? "No entries match" : `Nothing logged in ${monthLabel(month.year, month.month)}`}
            body={filtered ? "Try another filter or search." : "Salary, spending and investments you log appear here."}
            action={
              filtered ? (
                <Button onClick={clearAll}>Clear filters</Button>
              ) : (
                <Button variant="primary" onClick={() => openEntry()}>Add entry</Button>
              )
            }
          />
        ) : (
          <>
            <div className="mb-2 grid grid-cols-3 gap-2 rounded-2xl bg-surface-2 px-3.5 py-3">
              <span className="min-w-0">
                <span className="block text-[12px] font-medium text-ink-3">In</span>
                <Money value={totals.in} tone="income" className="block truncate text-[16px] font-semibold" />
              </span>
              <span className="min-w-0">
                <span className="block text-[12px] font-medium text-ink-3">Out</span>
                <Money value={totals.out} tone="expense" className="block truncate text-[16px] font-semibold" />
              </span>
              <span className="min-w-0 text-right">
                <span className="block text-[12px] font-medium text-ink-3">{filtered ? "Matching" : "Entries"}</span>
                <span className="num block text-[16px] font-semibold text-ink">{shown.length}</span>
              </span>
            </div>
            <EntryList entries={shown} onOpen={editEntry} sticky />
          </>
        )}
      </Card>
      </MonthSlide>
      )}
    </div>
  );
}
