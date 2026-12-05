import { useState, type ReactNode } from "react";
import { CalendarClock, ChevronRight, PartyPopper, ShieldCheck, TriangleAlert } from "lucide-react";
import { useAppStore } from "../lib/store";
import { useSafeToSpend } from "../lib/hooks";
import { saveKeepAside } from "../lib/plans";
import type { SafeToSpend } from "../lib/safeToSpend";
import { exactRupees, parseAmount, rupees, shortDate } from "../lib/format";
import { IncomeForm } from "../screens/settings/IncomeForm";
import { Button, Field, Money, MoneyInput, Sheet, Skeleton } from "./ui";
import { cx } from "./styles";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Whole rupees, rounded down so the card never says a little more than is safe. */
const whole = (n: number) => Math.floor(n + 1e-9);

/** "until salary on 1 Jan" or "until 31 Dec". */
const untilText = (s: SafeToSpend) => (s.payday ? `until salary on ${shortDate(s.payday.date)}` : `until ${shortDate(s.until)}`);

/**
 * Safe to spend today, at the top of This month: what can go on spending
 * today with everything due before salary still paid. Tap Plan to see how
 * it's worked out and change what's kept aside.
 */
export function SafeToSpendCard() {
  const s = useSafeToSpend();
  const [planOpen, setPlanOpen] = useState(false);
  const [addingIncome, setAddingIncome] = useState(false);

  if (!s) return <Skeleton className="mb-4 h-[172px] rounded-card" />;

  const over = s.leftToday < 0;
  const short = s.perDay <= 0;
  const used = s.perDay > 0 ? Math.min(1, s.spentToday / s.perDay) : 1;

  return (
    <section className="mb-4 rounded-card border border-line bg-surface p-[18px] shadow-card sm:p-6" aria-labelledby="safe-title">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p id="safe-title" className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
            <ShieldCheck className="h-4 w-4 text-accent" />
            {short ? "Nothing safe to spend" : over ? "Over today's amount by" : "Safe to spend today"}
          </p>
          <Money
            value={short ? 0 : over ? Math.ceil(-s.leftToday - 1e-9) : whole(s.leftToday)}
            animate
            tone="inherit"
            className={cx("figure mt-1.5 block text-[40px] leading-none sm:text-[46px]", over || short ? "text-danger" : "text-ink")}
          />
        </div>
        <Button size="sm" onClick={() => setPlanOpen(true)} className="shrink-0">
          Plan <ChevronRight className="-mr-1 h-4 w-4" />
        </Button>
      </div>

      {/* Today: what's gone out of today's amount. */}
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        <div
          className={cx("animate-grow-x h-full rounded-full transition-[width] duration-700 ease-out", over || short ? "bg-danger" : "bg-accent")}
          style={{ width: `${used * 100}%` }}
        />
      </div>
      <p className="mt-2 flex justify-between gap-3 text-[13px] text-ink-3">
        <span>{s.spentToday > 0 ? `${rupees(Math.round(s.spentToday))} spent today` : "Nothing spent today"}</span>
        {!short && <span>of {rupees(whole(s.perDay))}</span>}
      </p>

      <p className="mt-3 text-[14px] leading-snug text-ink-2">
        {short ? (
          s.free < 0 ? (
            <>
              What's due {untilText(s)} is <strong className="font-semibold text-danger">{rupees(-s.free)}</strong> more than your accounts hold
              {s.keepAside > 0 ? " after what you keep aside" : ""}.
            </>
          ) : (
            <>Everything in your accounts is due or kept aside {untilText(s)}.</>
          )
        ) : over ? (
          s.tomorrow !== null ? (
            <>
              Spend nothing more today and it's <strong className="font-semibold text-ink">{rupees(whole(s.tomorrow))}</strong> a day from tomorrow, {untilText(s)}.
            </>
          ) : (
            <>Salary's due tomorrow.</>
          )
        ) : (
          <>
            <strong className="font-semibold text-ink">{rupees(whole(s.perDay))}</strong> a day {untilText(s)} · {plural(s.days, "day")}
          </>
        )}
      </p>

      {s.salaryJustIn && (
        <button
          type="button"
          onClick={() => setPlanOpen(true)}
          className="mt-4 flex w-full items-center gap-3 rounded-2xl bg-accent-bg px-3.5 py-3 text-left transition-transform active:scale-[0.99]"
        >
          <PartyPopper className="h-5 w-5 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 text-[14px] text-ink">
            <span className="font-semibold">Salary's in: {rupees(s.salaryJustIn.amount)}.</span> See this month's plan.
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" />
        </button>
      )}
      {!s.payday && (
        <button
          type="button"
          onClick={() => setAddingIncome(true)}
          className="mt-4 flex w-full items-center gap-3 rounded-2xl bg-surface-2 px-3.5 py-3 text-left transition-transform active:scale-[0.99]"
        >
          <CalendarClock className="h-5 w-5 shrink-0 text-ink-2" />
          <span className="min-w-0 flex-1 text-[14px] text-ink">Add your salary day, so it plans from one pay day to the next.</span>
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" />
        </button>
      )}

      <PlanSheet s={s} open={planOpen} onClose={() => setPlanOpen(false)} />
      <IncomeForm open={addingIncome} onClose={() => setAddingIncome(false)} income={null} />
    </section>
  );
}

/** How Safe to spend is worked out, with what's kept aside to change. */
function PlanSheet({ s, open, onClose }: { s: SafeToSpend; open: boolean; onClose: () => void }) {
  const accounts = useAppStore((st) => st.accounts);
  const [showDues, setShowDues] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title={s.payday ? `Until salary on ${shortDate(s.payday.date)}` : `Until ${shortDate(s.until)}`}>
      <div className="text-[15px]">
        <Row label="In your accounts" sub={accounts.map((a) => `${a.name} ${exactRupees(a.balance)}${a.balance < 0 ? " owed" : ""}`).join(" · ")}>
          <Money value={s.inAccounts} exact />
        </Row>
        <div className="border-t border-line">
          <button
            type="button"
            onClick={() => setShowDues((v) => !v)}
            aria-expanded={showDues}
            className="flex w-full items-start justify-between gap-3 py-3 text-left"
            disabled={s.dues.length === 0}
          >
            <span className="min-w-0">
              <span className="block text-ink">Due before then</span>
              <span className="block text-[13px] text-ink-3">
                {s.dues.length === 0 ? "Nothing left to pay" : `${plural(s.dues.length, "payment")} · ${showDues ? "hide" : "show"}`}
              </span>
            </span>
            <Money value={-s.dueTotal} exact sign="−" className="shrink-0" />
          </button>
          {showDues && s.dues.length > 0 && (
            <ul className="mb-2 flex flex-col gap-1 rounded-2xl bg-surface-2 px-3 py-2 text-[14px]">
              {s.dues.map((d) => (
                <li key={`${d.billId}-${d.due.getTime()}`} className="flex items-center gap-2 py-1">
                  <span aria-hidden="true">{d.emoji}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{d.name}</span>
                  <span className={cx("shrink-0 text-[12px]", d.overdue ? "font-semibold text-warning" : "text-ink-3")}>
                    {d.overdue ? "overdue" : shortDate(d.due)}
                  </span>
                  <Money value={d.amount} exact className="w-[84px] shrink-0 text-right" />
                </li>
              ))}
            </ul>
          )}
        </div>
        <KeepAside s={s} />
        <div className="mt-1 rounded-2xl bg-accent-bg px-4 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="font-semibold text-ink">Free to spend</div>
            <div>
              <Money value={s.free} exact sign="auto" tone={s.free < 0 ? "expense" : "neutral"} className="figure text-[22px]" />
            </div>
          </div>
          <p className="mt-0.5 text-[13px] text-ink-2">
            {s.free > 0
              ? `${plural(s.days, "day")} to go: ${rupees(whole(s.perDay))} a day. What you don't spend one day carries on to the next.`
              : "Nothing to spend before then without dipping into what's due or kept aside."}
          </p>
        </div>
      </div>
      <p className="mt-4 text-[13px] leading-relaxed text-ink-3">
        What's due comes from your recurring payments: bills, EMIs, SIPs, and what's left of plans like petrol. A credit card's dues count
        against your accounts. Paying a bill or buying from a plan doesn't take from today's amount; other spending does.
      </p>
    </Sheet>
  );
}

function Row({ label, sub, children }: { label: string; sub?: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <span className="block text-ink">{label}</span>
        {sub && <span className="block text-[13px] leading-snug text-ink-3">{sub}</span>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Kept aside: money Safe to spend leaves alone, changed right here. */
function KeepAside({ s }: { s: SafeToSpend }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const amount = parseAmount(value);
  const valid = value.trim() === "" || (Number.isFinite(amount) && amount >= 0);
  const save = () => {
    if (!valid) return;
    saveKeepAside(value.trim() === "" ? 0 : Math.round(amount * 100) / 100);
    setEditing(false);
    useAppStore.getState().showToast("Saved");
  };
  return (
    <div className="border-t border-line pb-2">
      <div className="flex items-start justify-between gap-3 py-3">
        <div className="min-w-0">
          <span className="block text-ink">Kept aside</span>
          <span className="block text-[13px] text-ink-3">An emergency cushion or savings you won't touch</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {s.keepAside > 0 ? <Money value={-s.keepAside} exact sign="−" /> : <span className="text-ink-3">None</span>}
        </div>
      </div>
      {editing ? (
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field label="Keep aside" htmlFor="keep-aside" error={valid ? undefined : "Enter an amount, or leave it empty for none."}>
              <MoneyInput id="keep-aside" autoFocus value={value} onChange={setValue} placeholder="0" />
            </Field>
          </div>
          <Button variant="primary" onClick={save} className="mb-4 shrink-0">
            Save
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          className="-ml-3.5"
          onClick={() => {
            setValue(s.keepAside > 0 ? String(s.keepAside) : "");
            setEditing(true);
          }}
        >
          {s.keepAside > 0 ? "Change" : "Keep some aside"}
        </Button>
      )}
      {s.free < 0 && s.keepAside > 0 && (
        <p className="mt-1 flex items-center gap-1.5 text-[13px] text-warning">
          <TriangleAlert className="h-3.5 w-3.5" /> What's due needs some of what you keep aside.
        </p>
      )}
    </div>
  );
}
