import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, ArrowLeftRight, Pencil, Trash2 } from "lucide-react";
import { useAppStore, isCurrentMonth } from "../lib/store";
import { monthLabel, shortDate } from "../lib/format";
import { dayLabel, isEditable, isIncome, isInvestment, isSpending, isWithdrawal, toDateInput, txnDate } from "../lib/entries";
import { lookupCategory } from "../lib/categories";
import { deleteEntry } from "../lib/transactions";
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

/** How far an entry slides left to show Edit and Delete. */
const ACTIONS_PX = 148;
/** The entry that's slid open, so opening another closes it: only one at a time. */
let openRow: { token: object; close: () => void } | null = null;

/**
 * An entry you can slide left (on a phone) to show Edit and Delete behind it.
 * Tapping it still opens it; tapping it while open just closes it.
 */
function SwipeRow({ t, onOpen }: { t: Transaction; onOpen: (t: Transaction) => void }) {
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  // Shut and settled: Edit and Delete are hidden, so their colour can't show at the row's rounded edges.
  const [rest, setRest] = useState(true);
  const drag = useRef<{ id: number; x0: number; y0: number; from: number; sideways: boolean | null } | null>(null);
  // A slide ends in a click on the row; that click shouldn't open it.
  const slid = useRef(false);

  const me = useRef({});

  const close = () => {
    setX(0);
    // Already shut, or no slide back (reduced motion): there's no transition to wait for.
    if (x === 0 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setRest(true);
    if (openRow?.token === me.current) openRow = null;
  };
  const open = () => {
    if (openRow && openRow.token !== me.current) openRow.close();
    openRow = { token: me.current, close };
    setRest(false);
    setX(-ACTIONS_PX);
  };
  useEffect(() => {
    const token = me.current;
    return () => {
      if (openRow?.token === token) openRow = null;
    };
  }, []);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    slid.current = false;
    if (e.pointerType !== "touch") return;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: x, sideways: null };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (d.sideways === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      d.sideways = Math.abs(dx) > Math.abs(dy);
      if (!d.sideways) return;
      // Keep getting the moves if the finger leaves the row (not possible for every pointer).
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* carry on without */
      }
      setDragging(true);
      setRest(false);
      slid.current = true;
    }
    if (!d.sideways) return;
    // A little give past the buttons, none to the right.
    setX(Math.max(-ACTIONS_PX - 28, Math.min(0, d.from + dx)));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.sideways) return;
    setDragging(false);
    if (d.from + (e.clientX - d.x0) < -ACTIONS_PX / 2) open();
    else close();
  };

  const tap = (entry: Transaction) => {
    if (slid.current) return void (slid.current = false);
    if (x !== 0) return close();
    onOpen(entry);
  };
  const remove = () => {
    if (!window.confirm("Delete this entry? The amount goes back into the account.")) return;
    close();
    deleteEntry(t).then(
      () => useAppStore.getState().showToast("Deleted"),
      (err) => {
        console.error("Delete entry failed", err);
        window.alert("Couldn't delete. Try again.");
      },
    );
  };

  const action = "flex flex-1 flex-col items-center justify-center gap-1 text-[12px] font-semibold";
  return (
    // Rounded only while slid, so the dividers between entries stay straight.
    <div className={cx("relative overflow-hidden", !rest && "rounded-2xl")} data-no-swipe>
      <div className={cx("absolute inset-y-0 right-0 flex", rest && "invisible")} style={{ width: ACTIONS_PX }} inert={x === 0} aria-hidden={x === 0}>
        <button type="button" onClick={() => { close(); onOpen(t); }} className={cx(action, "bg-surface-3 text-ink")}>
          <Pencil className="h-[18px] w-[18px]" />
          Edit
        </button>
        <button type="button" onClick={remove} className={cx(action, "bg-danger text-white")}>
          <Trash2 className="h-[18px] w-[18px]" />
          Delete
        </button>
      </div>
      <div
        className={cx("relative bg-surface", !dragging && "transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none")}
        style={{ transform: x ? `translateX(${x}px)` : undefined, touchAction: "pan-y" }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onTransitionEnd={() => x === 0 && setRest(true)}
      >
        <EntryRow t={t} onOpen={tap} />
      </div>
    </div>
  );
}

/**
 * Entries grouped by day, newest first, each day with what it added up to.
 * `sticky` keeps each day's heading at the top while you scroll its entries
 * (under the slim bar on phones), and lets you slide an entry for Edit and Delete.
 */
export function EntryList({ entries, onOpen, sticky }: { entries: Transaction[]; onOpen?: (t: Transaction) => void; sticky?: boolean }) {
  const groups = new Map<string, Transaction[]>();
  for (const t of [...entries].sort((a, b) => txnDate(b).getTime() - txnDate(a).getTime())) {
    const key = toDateInput(txnDate(t));
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return (
    <div className={cx("flex flex-col", sticky ? "gap-2" : "gap-4")}>
      {[...groups.entries()].map(([key, list]) => {
        const net = list.reduce((s, t) => {
          const { sign } = entryLook(t);
          return sign === "+" ? s + t.amount : sign === "−" ? s - t.amount : s;
        }, 0);
        return (
          <div key={key}>
            <div
              className={cx(
                "flex items-center justify-between text-[11px] font-bold uppercase tracking-[0.08em] text-ink-3",
                sticky
                  ? "sticky top-[calc(env(safe-area-inset-top)+48px)] z-10 -mx-[18px] mb-0.5 bg-surface px-[22px] py-2 sm:-mx-6 sm:px-7 lg:top-0"
                  : "mb-1 px-1",
              )}
            >
              <span>{dayLabel(txnDate(list[0]))}</span>
              {net !== 0 && <Money value={Math.abs(net)} sign={net > 0 ? "+" : "−"} tone="muted" className="text-[12px] font-semibold normal-case tracking-normal" />}
            </div>
            <div className="divide-y divide-line">
              {list.map((t) =>
                sticky && onOpen && isEditable(t) ? <SwipeRow key={t.id} t={t} onOpen={onOpen} /> : <EntryRow key={t.id} t={t} onOpen={onOpen} />,
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
