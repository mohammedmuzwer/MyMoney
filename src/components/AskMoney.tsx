import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowUp, CalendarClock, Lock, PiggyBank, Receipt, Sparkles, Target, TrendingDown, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { useAppStore } from "../lib/store";
import { answerQuestion, monthRecap, parseQuestion, rangeFor, SUGGESTIONS, type Answer, type AnswerRow, type RecapPoint } from "../lib/ask";
import { readEntriesBetween } from "../lib/transactions";
import { useMonthEntries, usePastMonthsEntries } from "../lib/hooks";
import { monthLabel } from "../lib/format";
import type { Transaction } from "../lib/types";
import { EntryRow } from "./entries";
import { Chip, Money, Sheet, SkeletonRows, TextInput } from "./ui";
import { cx } from "./styles";

/** This month's header button that opens Ask My Money. `compact` (when Today shows beside the month) keeps it to the icon on phones. */
export function AskButton({ onClick, compact }: { onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Ask My Money"
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent-bg px-2.5 text-[13px] font-semibold text-accent transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-95 sm:px-3"
    >
      <Sparkles className="h-4 w-4" />
      <span className={cx("pr-0.5", compact ? "hidden sm:inline" : "inline")}>Ask</span>
    </button>
  );
}

type Turn = { id: number; question: string; answer: Answer | null; failed?: boolean };

/**
 * Ask My Money: type a question about your money ("food last month", "can I
 * afford ₹20,000?") and get the answer from your own entries, accounts and
 * payments, worked out on this device. Opens with this month so far.
 */
export function AskSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const editEntry = useAppStore((s) => s.editEntry);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const seq = useRef(0);
  const end = useRef<HTMLDivElement>(null);

  const ask = async (raw: string) => {
    const question = raw.trim();
    if (!question) return;
    setText("");
    const id = ++seq.current;
    setTurns((ts) => [...ts, { id, question, answer: null }]);
    const s = useAppStore.getState();
    const now = new Date();
    try {
      const q = parseQuestion(question, { accounts: s.accounts, categories: s.categories, labels: s.labels }, now);
      const range = rangeFor(q, now);
      const entries = range ? await readEntriesBetween(range.from, range.to) : [];
      const keepAside = (s.plans.find((p) => p.id === "main") ?? s.plans[0])?.keepAside ?? 0;
      const answer = answerQuestion(q, {
        entries,
        accounts: s.accounts,
        bills: s.bills,
        incomes: s.incomes,
        investments: s.investments,
        loans: s.loans,
        budgets: s.budgets,
        keepAside,
        now,
      });
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, answer } : t)));
    } catch (e) {
      console.error("Answering a question failed", e);
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, failed: true } : t)));
    }
  };

  // Keep the newest question and its answer in view.
  useEffect(() => {
    if (!turns.length) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    end.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
  }, [turns]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void ask(text);
  };

  const footer = (
    <>
      <form onSubmit={submit} className="flex items-center gap-2">
        <TextInput
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask about your money"
          aria-label="Your question"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={200}
          className="h-11 flex-1 rounded-full text-[16px]"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          aria-label="Ask"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary transition-[opacity,transform] duration-150 active:scale-95 disabled:opacity-40 disabled:active:scale-100"
        >
          <ArrowUp className="h-5 w-5" strokeWidth={2.4} />
        </button>
      </form>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[11px] text-ink-3">
        <Lock className="h-3 w-3 shrink-0" />
        Worked out on this device. Nothing is sent anywhere.
      </p>
    </>
  );

  return (
    <Sheet open={open} onClose={onClose} title="Ask My Money" footer={footer}>
      <MonthSoFar />
      {turns.length === 0 && (
        <div className="mt-5">
          <p className="mb-2 text-[13px] font-medium text-ink-2">Try asking</p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <Chip key={s} onClick={() => void ask(s)}>
                {s}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {turns.map((t, i) => (
        <TurnView key={t.id} turn={t} last={i === turns.length - 1} onAsk={(s) => void ask(s)} onOpenEntry={editEntry} />
      ))}
      <div ref={end} className="h-1" />
    </Sheet>
  );
}

const POINT_ICON: Record<RecapPoint["icon"], LucideIcon> = {
  down: TrendingDown,
  up: TrendingUp,
  due: CalendarClock,
  kept: PiggyBank,
  budget: Target,
  big: Receipt,
  spent: Wallet,
};

const pointTone = (p: RecapPoint) => (p.tone === "good" ? "text-income" : p.tone === "warn" ? "text-warning" : "text-ink-3");

function Points({ points }: { points: RecapPoint[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {points.map((p) => {
        const Icon = POINT_ICON[p.icon];
        return (
          <li key={p.text} className="flex items-start gap-2.5 text-[14px] leading-snug text-ink">
            <Icon className={cx("mt-0.5 h-4 w-4 shrink-0", pointTone(p))} />
            <span>{p.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** This month in a few lines, kept live while the panel is open. */
function MonthSoFar() {
  const bills = useAppStore((s) => s.bills);
  const budgets = useAppStore((s) => s.budgets);
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const current = useMonthEntries(y, m);
  const past = usePastMonthsEntries(y, m, 1);
  const points = useMemo(
    () => (current && past && !past.loading ? monthRecap([...current, ...past.txns], bills, budgets, y, m, new Date()) : null),
    [current, past, bills, budgets, y, m],
  );

  return (
    <section className="rounded-2xl bg-surface-2 px-3.5 py-3">
      <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-3">{monthLabel(y, m).split(" ")[0]} so far</p>
      {points === null ? (
        <SkeletonRows count={3} />
      ) : points.length === 0 ? (
        <p className="text-[14px] text-ink-2">Nothing logged this month yet.</p>
      ) : (
        <Points points={points} />
      )}
    </section>
  );
}

const rowTone = (r: AnswerRow) => (r.tone === "warning" ? "inherit" : r.tone ?? "neutral");

function TurnView({ turn, last, onAsk, onOpenEntry }: { turn: Turn; last: boolean; onAsk: (q: string) => void; onOpenEntry: (t: Transaction) => void }) {
  const a = turn.answer;
  return (
    <div className="mt-5">
      <div className="flex justify-end">
        <p className="max-w-[85%] break-words rounded-[20px] rounded-br-md bg-primary px-3.5 py-2 text-[15px] leading-snug text-on-primary">{turn.question}</p>
      </div>
      <div className="mt-3" aria-live="polite">
        {turn.failed ? (
          <p className="text-[14px] text-danger">Couldn't read your entries just now. Try again.</p>
        ) : !a ? (
          <span className="inline-flex gap-1 py-2" aria-label="Working it out">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-2 w-2 animate-pulse rounded-full bg-ink-3" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </span>
        ) : (
          <>
            <p className="text-[15px] leading-snug text-ink">{a.text}</p>
            {a.note && <p className="mt-1 text-[13px] leading-snug text-ink-2">{a.note}</p>}
            {a.points && a.points.length > 0 && (
              <div className="mt-3">
                <Points points={a.points} />
              </div>
            )}
            {a.rows && a.rows.length > 0 && (
              <ul className="mt-3 divide-y divide-line rounded-2xl border border-line px-3.5">
                {a.rows.map((r, i) => (
                  <li key={`${r.label}-${i}`} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-medium text-ink">{r.label}</span>
                      {r.sub && <span className={cx("block truncate text-[12px]", r.tone === "warning" ? "text-warning" : "text-ink-3")}>{r.sub}</span>}
                    </span>
                    <Money value={r.amount} sign={r.sign} tone={rowTone(r)} className={cx("shrink-0 text-[14px] font-semibold", r.tone === "warning" && "text-warning")} />
                  </li>
                ))}
              </ul>
            )}
            {a.entries && a.entries.length > 0 && (
              <div className="mt-2 divide-y divide-line">
                {a.entries.map((t) => (
                  <EntryRow key={t.id} t={t} showDate onOpen={onOpenEntry} />
                ))}
              </div>
            )}
            {!!a.more && <p className="mt-1 text-[12px] text-ink-3">and {a.more} more</p>}
            {last && a.followUps.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {a.followUps.map((f) => (
                  <Chip key={f} onClick={() => onAsk(f)}>
                    {f}
                  </Chip>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
