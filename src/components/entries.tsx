import { ChevronLeft, ChevronRight, ArrowLeftRight } from "lucide-react";
import { useAppStore, isCurrentMonth } from "../lib/store";
import { monthLabel, shortDate } from "../lib/format";
import { dayLabel, isEditable, isIncome, isInvestment, isSpending, isWithdrawal, toDateInput, txnDate } from "../lib/entries";
import { lookupCategory } from "../lib/categories";
import type { Transaction } from "../lib/types";
import { CategoryIcon } from "./CategoryIcon";
import { IconButton, Money } from "./ui";
import { cx, type Tone } from "./styles";

/** ‹ November 2026 › — the month shown on This month and Entries. */
export function MonthSwitcher() {
  const month = useAppStore((s) => s.month);
  const shiftMonth = useAppStore((s) => s.shiftMonth);
  const goToCurrentMonth = useAppStore((s) => s.goToCurrentMonth);
  const current = isCurrentMonth(month);

  return (
    <div className="flex items-center gap-1">
      <IconButton label="Previous month" onClick={() => shiftMonth(-1)}>
        <ChevronLeft className="h-5 w-5" />
      </IconButton>
      <span className="figure min-w-[150px] text-center text-[19px] text-ink">
        {monthLabel(month.year, month.month)}
      </span>
      <IconButton label="Next month" onClick={() => shiftMonth(1)} disabled={current}>
        <ChevronRight className="h-5 w-5" />
      </IconButton>
      {!current && (
        <button type="button" onClick={goToCurrentMonth} className="ml-1 rounded-full bg-accent-bg px-3 py-1 text-[13px] font-semibold text-accent hover:opacity-90">
          Today
        </button>
      )}
    </div>
  );
}

/** How an entry reads in a list: colour, sign and label. */
function entryLook(t: Transaction): { tone: Tone; sign: "+" | "−" | undefined; kind: string } {
  if (isIncome(t)) return { tone: "income", sign: "+", kind: "Income" };
  if (isWithdrawal(t)) return { tone: "invest", sign: "+", kind: "Taken out" };
  if (isInvestment(t)) return { tone: "invest", sign: "−", kind: "Invested" };
  if (isSpending(t)) return { tone: "expense", sign: "−", kind: t.type === "emi" ? "EMI / bill" : "Spent" };
  return { tone: "neutral", sign: undefined, kind: "Transfer" };
}

const kindOf = (t: Transaction) =>
  t.type === "income" ? "income" : isInvestment(t) || isWithdrawal(t) ? "invest" : t.type === "emi" ? "bill" : "expense";

/** One entry; `showDate` puts its day first ("3 Dec · Food · SBI") where the list isn't grouped by day. */
export function EntryRow({ t, onOpen, showDate }: { t: Transaction; onOpen?: (t: Transaction) => void; showDate?: boolean }) {
  const look = entryLook(t);
  const custom = useAppStore((s) => s.categories);
  const investments = useAppStore((s) => s.investments);
  const cat = lookupCategory(kindOf(t), t.category, custom);
  const isTransfer = t.type === "transfer";
  const where = isTransfer
    ? `${t.accountName ?? "?"} → ${t.toAccountName ?? "?"}`
    : t.accountName ?? (t.source === "wallet" ? "Wallet" : "");
  const note = t.note?.trim();
  // Money taken out of an investment reads "DSP Small Cap Fund", "Taken out → SBI".
  const holding = isWithdrawal(t) ? investments.find((i) => i.id === t.investmentId)?.name ?? t.category : null;
  // A transfer's note often just repeats its route; don't show it twice.
  const title = note && note !== where ? note : isTransfer ? "Transfer" : holding ?? t.category;
  const sub = isTransfer
    ? where
    : holding
      ? [title !== holding ? holding : null, `Taken out → ${t.accountName ?? "?"}`].filter(Boolean).join(" · ")
      : [title !== t.category ? t.category : null, where].filter(Boolean).join(" · ");
  const editable = isEditable(t) && !!onOpen;

  return (
    <button
      type="button"
      onClick={() => editable && onOpen?.(t)}
      disabled={!editable}
      className={cx(
        "flex w-full items-center gap-3 px-1 py-3 text-left",
        editable && "rounded-2xl transition-[background-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.985] active:bg-surface-2",
      )}
    >
      {isTransfer ? (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-surface-2" aria-hidden="true">
          <ArrowLeftRight className="h-[18px] w-[18px] text-ink-2" />
        </span>
      ) : (
        <CategoryIcon name={cat.name} emoji={cat.emoji} color={cat.color} size="xl" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium text-ink">{title}</span>
        <span className="block truncate text-[13px] text-ink-3">
          {showDate && `${shortDate(txnDate(t))} · `}
          {sub || look.kind}
        </span>
      </span>
      <Money value={t.amount} sign={look.sign} tone={look.tone} className="shrink-0 text-[15px] font-semibold" />
    </button>
  );
}

/** Entries grouped by day, newest first. */
export function EntryList({ entries, onOpen }: { entries: Transaction[]; onOpen?: (t: Transaction) => void }) {
  const groups = new Map<string, Transaction[]>();
  for (const t of [...entries].sort((a, b) => txnDate(b).getTime() - txnDate(a).getTime())) {
    const key = toDateInput(txnDate(t));
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return (
    <div className="flex flex-col gap-4">
      {[...groups.entries()].map(([key, list]) => {
        const net = list.reduce((s, t) => {
          const { sign } = entryLook(t);
          return sign === "+" ? s + t.amount : sign === "−" ? s - t.amount : s;
        }, 0);
        return (
          <div key={key}>
            <div className="mb-1 flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-3">
              <span>{dayLabel(txnDate(list[0]))}</span>
              {net !== 0 && <Money value={net} sign="auto" tone="muted" className="text-[12px] font-semibold normal-case tracking-normal" />}
            </div>
            <div className="divide-y divide-line">
              {list.map((t) => (
                <EntryRow key={t.id} t={t} onOpen={onOpen} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
