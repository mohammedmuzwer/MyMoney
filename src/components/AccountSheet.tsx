import { useMemo } from "react";
import { ArrowDownToLine, Pencil, Minus } from "lucide-react";
import { useAppStore, defaultAccount, isCurrentMonth } from "../lib/store";
import { useMonthEntries, useTopUpOutlooks } from "../lib/hooks";
import { TopUpChance } from "./TopUpChance";
import { accountFlow } from "../lib/entries";
import { billsForMonth } from "../lib/bills";
import { activeTopUp, plannedTopUps } from "../lib/topUp";
import { ACCOUNT_TYPE_LABEL, exactRupees, monthLabel, ordinal, rupees } from "../lib/format";
import type { Account } from "../lib/types";
import { cardLimitLeft, cardLimitText } from "../lib/wealthMath";
import { Button, Money, Sheet, SkeletonRows } from "./ui";
import { cx } from "./styles";
import { EntryList } from "./entries";

/**
 * One account at a glance, e.g. "how much is left in my PhonePe wallet?":
 * the balance now, what came in and went out this month, what's still due
 * from it, and its entries. Top up, spend or correct the balance from here.
 */
export function AccountSheet({
  account,
  onClose,
  onEdit,
}: {
  account: Account | null;
  onClose: () => void;
  /** Opens the account's edit form (name, type, balance). */
  onEdit: (a: Account) => void;
}) {
  // Follow the live account, so the balance updates after a top-up or a
  // payment, and the sheet goes away if the account is deleted.
  const live = useAppStore((s) => s.accounts.find((a) => a.id === account?.id)) ?? null;
  return (
    <Sheet open={!!live} onClose={onClose} title={live?.name ?? ""}>
      {live && <AccountDetails acc={live} onEdit={onEdit} />}
    </Sheet>
  );
}

function AccountDetails({ acc, onEdit }: { acc: Account; onEdit: (a: Account) => void }) {
  const accounts = useAppStore((s) => s.accounts);
  const bills = useAppStore((s) => s.bills);
  const month = useAppStore((s) => s.month);
  const openEntry = useAppStore((s) => s.openEntry);
  const editEntry = useAppStore((s) => s.editEntry);
  const entries = useMonthEntries(month.year, month.month);

  const main = defaultAccount(accounts);
  const monthName = monthLabel(month.year, month.month).split(" ")[0];
  const current = isCurrentMonth(month);

  const flow = useMemo(() => accountFlow(entries ?? [], acc.id), [entries, acc.id]);
  const dueAll = useMemo(
    () => billsForMonth(bills, month.year, month.month, undefined, entries ?? []).filter((d) => !d.paid),
    [bills, month, entries],
  );
  const dueHere = dueAll.filter((d) => d.bill.accountId === acc.id);
  const stillToPay = dueHere.reduce((s, d) => s + d.left, 0);
  const balance = acc.balance ?? 0;
  const isCard = acc.type === "credit";
  const owed = isCard ? Math.round(Math.max(0, -balance) * 100) / 100 : 0;
  const limitLeft = cardLimitLeft(acc);
  // A wallet that would go below its line after paying what's due gets topped up.
  const topUps = useMemo(() => {
    if (!current) return { change: {} as Record<string, number>, list: [] };
    const leftFrom = (id: string) => dueAll.filter((d) => d.bill.accountId === id).reduce((s, d) => s + d.left, 0);
    return plannedTopUps(accounts, leftFrom);
  }, [current, accounts, dueAll]);
  const topUpsHere = topUps.list.filter((t) => t.wallet.id === acc.id || t.from.id === acc.id);
  const afterPaying = balance - stillToPay + (topUps.change[acc.id] ?? 0);
  const rule = activeTopUp(acc);
  const ruleFrom = rule && accounts.find((a) => a.id === rule.fromAccountId);
  // Will it top up before the month ends? Always about this month, whichever month is open.
  const outlook = useTopUpOutlooks()?.find((o) => o.wallet.id === acc.id);

  const tags = [ACCOUNT_TYPE_LABEL[acc.type], acc.isPrimary && "Main account", acc.useForSpending && "Pays expenses first"]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-[13px] text-ink-3">{tags}</p>
        {rule && ruleFrom && (
          <p className="mt-1 text-[13px] text-ink-2">
            Auto top-up: {rupees(rule.amount)} from {ruleFrom.name} when it goes below {rupees(rule.below)}
          </p>
        )}
        {isCard ? (
          // A card: what's owed on it, and how much of the limit is left.
          <>
            <p className="mt-2 text-sm text-ink-2">{balance > 0 ? "Paid in advance" : "You owe"}</p>
            <Money value={Math.abs(balance)} exact className="figure mt-1 block text-[40px] leading-none text-ink" />
            {limitLeft !== null && acc.creditLimit ? (
              <div className="mt-3">
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <div
                    className={cx("h-full rounded-full", limitLeft < 0 ? "bg-danger" : "bg-[var(--flow-out)]")}
                    style={{ width: `${Math.min(100, Math.max(0, (-Math.min(0, balance) / acc.creditLimit) * 100))}%` }}
                  />
                </div>
                <p className={cx("mt-1.5 text-[13px]", limitLeft < 0 ? "font-semibold text-danger" : "text-ink-2")}>{cardLimitText(acc)}</p>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-ink-2">Balance now</p>
            <Money
              value={balance}
              exact
              tone={balance < 0 ? "expense" : "neutral"}
              className="figure mt-1 block text-[40px] leading-none"
            />
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {main && main.id !== acc.id && (
          <Button
            variant="primary"
            size="sm"
            icon={<ArrowDownToLine className="h-4 w-4" />}
            onClick={() =>
              openEntry(
                isCard
                  ? // Paying the card's bill moves money from the main account onto the card.
                    { mode: "transfer", accountId: main.id, toAccountId: acc.id, amount: owed || undefined, note: `${acc.name} bill` }
                  : { mode: "transfer", accountId: main.id, toAccountId: acc.id, note: `Add money to ${acc.name}` },
              )
            }
          >
            {isCard ? "Pay bill" : "Add money"}
          </Button>
        )}
        <Button size="sm" icon={<Minus className="h-4 w-4" />} onClick={() => openEntry({ mode: "expense", accountId: acc.id })}>
          {isCard ? "Spend on it" : "Spend from it"}
        </Button>
        <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => onEdit(acc)}>
          {isCard ? "Edit card" : "Update balance"}
        </Button>
      </div>

      <div className="rounded-xl bg-surface-2 px-3 py-2.5 text-sm">
        <p className="mb-1 text-[13px] font-medium text-ink-3">In {monthName}</p>
        <div className="flex justify-between text-ink-2">
          <span>{isCard ? "Bill paid" : "Came in"}</span>
          <Money value={flow.inflow} exact sign={flow.inflow ? "+" : undefined} tone={flow.inflow ? "income" : "neutral"} />
        </div>
        <div className="flex justify-between text-ink-2">
          <span>{isCard ? "Spent on it" : "Went out"}</span>
          <Money value={flow.outflow} exact sign={flow.outflow ? "−" : undefined} tone={flow.outflow ? "expense" : "neutral"} />
        </div>
        {current && (stillToPay > 0 || topUpsHere.length > 0) && (
          <>
            {stillToPay > 0 && (
              <>
                <div className="mt-1.5 flex justify-between border-t border-line pt-1.5 text-ink-2">
                  <span>Still to pay from it</span>
                  <Money value={-stillToPay} exact sign="auto" />
                </div>
                <ul className="text-[13px] text-ink-3">
                  {dueHere.map((d) => (
                    <li key={d.bill.id} className="flex justify-between gap-2 pl-2">
                      <span className="truncate">
                        {d.bill.name} · {d.spent > 0 ? `${exactRupees(d.left)} left of ${rupees(d.amount)}` : d.overdue ? "overdue" : `due ${ordinal(d.due.getDate())}`}
                      </span>
                      <Money value={d.left} exact />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {topUpsHere.map((t) => (
              <div key={t.wallet.id} className="flex justify-between text-ink-2">
                <span>
                  {t.wallet.id === acc.id ? `Top up from ${t.from.name}` : `Top up to ${t.wallet.name}`}
                  {t.times > 1 ? ` (${t.times}×)` : ""}
                </span>
                <Money
                  value={t.wallet.id === acc.id ? t.amount : -t.amount}
                  sign={t.wallet.id === acc.id ? "+" : "auto"}
                  tone={t.wallet.id === acc.id ? "income" : "neutral"}
                />
              </div>
            ))}
            <div className="mt-1.5 flex justify-between border-t border-line pt-1.5 font-semibold text-ink">
              <span>Left after paying</span>
              <Money value={afterPaying} exact sign="auto" tone={afterPaying < 0 ? "expense" : "neutral"} />
            </div>
          </>
        )}
      </div>

      {outlook && <TopUpChance o={outlook} />}

      <div>
        <p className="mb-1 px-1 text-[13px] font-medium text-ink-3">Entries in {monthName}</p>
        {entries === null ? (
          <SkeletonRows count={4} />
        ) : flow.entries.length === 0 ? (
          <p className="py-4 text-center text-sm text-ink-3">Nothing in or out of {acc.name} yet.</p>
        ) : (
          <EntryList entries={flow.entries} onOpen={editEntry} />
        )}
      </div>
    </div>
  );
}
