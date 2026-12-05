import { useMemo, useState } from "react";
import { Search, ListChecks } from "lucide-react";
import { useAppStore } from "../lib/store";
import { useMonthEntries } from "../lib/hooks";
import { isIncome, isInvestment, isSpending, isWithdrawal } from "../lib/entries";
import { monthLabel } from "../lib/format";
import type { Transaction } from "../lib/types";
import { MonthSwitcher, EntryList } from "../components/entries";
import { MonthSlide } from "../components/MonthSlide";
import { Button, Card, Chip, EmptyState, Money, PageHeader, Select, SkeletonRows } from "../components/ui";
import { inputClass, cx } from "../components/styles";

type Kind = "all" | "income" | "spent" | "invested" | "transfer";

const KINDS: { value: Kind; label: string }[] = [
  { value: "all", label: "All" },
  { value: "income", label: "Income" },
  { value: "spent", label: "Spent" },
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

  const [kind, setKind] = useState<Kind>("all");
  const [search, setSearch] = useState("");
  const [accountId, setAccountId] = useState("");
  const [label, setLabel] = useState("");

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

  return (
    <div>
      <PageHeader title="Entries">
        <MonthSwitcher />
      </PageHeader>

      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes, categories, accounts"
            aria-label="Search entries"
            className={cx(inputClass, "pl-9")}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Filter by account" className="sm:w-44">
            <option value="">All accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
          <Select value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Filter by label" className="sm:w-40">
            <option value="">All labels</option>
            {labels.map((l) => (
              <option key={l.id} value={l.name}>
                {l.name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto">
        {KINDS.map((k) => (
          <Chip key={k.value} active={kind === k.value} onClick={() => setKind(k.value)}>
            {k.label}
          </Chip>
        ))}
      </div>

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
                <Button onClick={() => { setKind("all"); setSearch(""); setAccountId(""); setLabel(""); }}>Clear filters</Button>
              ) : (
                <Button variant="primary" onClick={() => openEntry()}>Add entry</Button>
              )
            }
          />
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line pb-3 text-sm text-ink-2">
              <span>{shown.length} {shown.length === 1 ? "entry" : "entries"}</span>
              {totals.in > 0 && <span>In <Money value={totals.in} tone="income" className="font-semibold" /></span>}
              {totals.out > 0 && <span>Out <Money value={totals.out} tone="expense" className="font-semibold" /></span>}
              <span className="ml-auto hidden text-[13px] text-ink-3 sm:inline">Tap an entry to edit it</span>
            </div>
            <EntryList entries={shown} onOpen={editEntry} />
          </>
        )}
      </Card>
      </MonthSlide>
    </div>
  );
}
