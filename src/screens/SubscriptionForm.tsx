import { useState } from "react";
import { CalendarCheck } from "lucide-react";
import { useAppStore } from "../lib/store";
import { addUpcomingBill, deleteUpcomingBill, updateUpcomingBill } from "../lib/transactions";
import { lookupCategory } from "../lib/categories";
import { isSubscriptionBill } from "../lib/bills";
import { dateInputToISO, toDateInput } from "../lib/entries";
import { parseAmount, rupees } from "../lib/format";
import { brandOf, categoryForSubscription, isCycle, POPULAR_SUBSCRIPTIONS, renewalDateOf, scheduleFrom, type SubscriptionCycle } from "../lib/subscriptions";
import type { UpcomingBill } from "../lib/types";
import { AccountPicker, Chip, ErrorNote, Field, FormFooter, MoneyInput, Segmented, Sheet, TextInput, Toggle } from "../components/ui";

const CYCLES: { value: SubscriptionCycle; label: string }[] = [
  { value: "monthly", label: "Month" },
  { value: "quarterly", label: "3 months" },
  { value: "yearly", label: "Year" },
  { value: "days", label: "Few days" },
];
/** Common plan lengths: phone plans run 28, 56 or 84 days. */
const DAY_PLANS = [28, 56, 84];
const WEEKDAY = new Intl.DateTimeFormat("en-IN", { weekday: "short" });
const DAY_MONTH = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
/** "Tue, 12 Jan 2027". */
const longDate = (d: Date) => `${WEEKDAY.format(d)}, ${DAY_MONTH.format(d)} ${d.getFullYear()}`;

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const daysFrom = (a: Date, b: Date) => Math.round((dayStart(b).getTime() - dayStart(a).getTime()) / 86_400_000);
const fromInput = (v: string) => {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/**
 * Add or change a subscription in one short sheet: tap a service (or type
 * one), its price, how often it renews, and any one date you know of it.
 * The day you subscribed, a day it was paid, or the day it renews next all
 * work: the app works out the rest and shows the next renewal as you go.
 */
export function SubscriptionForm({ open, onClose, bill, draft }: { open: boolean; onClose: () => void; bill: UpcomingBill | null; draft?: Partial<UpcomingBill> }) {
  return (
    <Sheet open={open} onClose={onClose} title={bill ? "Edit subscription" : "Add subscription"}>
      {open && <SubscriptionBody bill={bill} draft={draft} onDone={onClose} />}
    </Sheet>
  );
}

function SubscriptionBody({ bill, draft, onDone }: { bill: UpcomingBill | null; draft?: Partial<UpcomingBill>; onDone: () => void }) {
  const accounts = useAppStore((s) => s.accounts);
  const bills = useAppStore((s) => s.bills);
  const custom = useAppStore((s) => s.categories);
  const init: Partial<UpcomingBill> | null = bill ?? draft ?? null;
  const [now] = useState(() => new Date());
  const [name, setName] = useState(init?.name ?? "");
  const [amount, setAmount] = useState(init?.amount ? String(init.amount) : "");
  const [startCycle] = useState<SubscriptionCycle>(isCycle(init?.frequency) ? init.frequency : "monthly");
  const [cycle, setCycle] = useState(startCycle);
  const [startEvery] = useState(String(init?.everyDays ?? 28));
  const [every, setEvery] = useState(startEvery);
  // The date shown first: when it next renews, else when it was last paid, else today.
  const [startDate] = useState(() => {
    const last = init?.lastPaidDate ? new Date(init.lastPaidDate) : null;
    const known = (bill && renewalDateOf(bill, now)) || (last && !Number.isNaN(last.getTime()) ? last : null) || now;
    return toDateInput(known);
  });
  const [date, setDate] = useState(startDate);
  const [accountId, setAccountId] = useState(init?.accountId ?? "");
  const [autoPay, setAutoPay] = useState(init?.autoPay ?? false);
  const [active, setActive] = useState(init?.isActive ?? true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const days = Number(every);
  const daysOk = cycle !== "days" || (Number.isInteger(days) && days >= 1 && days <= 366);
  const schedule = date && daysOk ? scheduleFrom(fromInput(date), cycle, days, now) : null;
  // Left as it was, a payment keeps its own schedule (and shows if it's late).
  const touched = !bill || date !== startDate || cycle !== startCycle || (cycle === "days" && every !== startEvery);
  const next = touched ? (schedule?.next ?? null) : renewalDateOf(bill, now);

  const value = parseAmount(amount);
  const priced = Number.isFinite(value) && value > 0;
  const perYear = !priced || !daysOk ? 0 : cycle === "yearly" ? value : cycle === "quarterly" ? value * 4 : cycle === "days" ? (value * 365) / days : value * 12;
  const cost = !priced
    ? ""
    : cycle === "monthly"
      ? `${rupees(value)} a month · ${rupees(Math.round(perYear))} a year`
      : cycle === "yearly"
        ? `${rupees(value)} a year · about ${rupees(Math.round(perYear / 12))} a month`
        : `${rupees(value)} every ${cycle === "days" ? `${days} days` : "3 months"} · ${rupees(Math.round(perYear))} a year`;

  // Services already set up aren't offered again.
  const taken = new Set(bills.filter(isSubscriptionBill).map((b) => b.name.trim().toLowerCase()));
  const picks = POPULAR_SUBSCRIPTIONS.filter((p) => !taken.has(p.name.toLowerCase()));
  const pick = (p: (typeof POPULAR_SUBSCRIPTIONS)[number]) => {
    setName(p.name);
    if (p.everyDays) {
      setCycle("days");
      setEvery(String(p.everyDays));
    } else if (cycle === "days") {
      setCycle("monthly");
    }
    // Straight on to the price.
    requestAnimationFrame(() => document.getElementById("sub-amount")?.focus());
  };

  const save = async () => {
    if (!name.trim()) return setError("Give it a name, like Netflix.");
    if (!priced) return setError("Enter what it costs.");
    if (!daysOk) return setError("Enter how many days a plan lasts, like 28.");
    if (!schedule) return setError("Pick a date it renews or renewed.");
    const account = accounts.find((a) => a.id === accountId);
    if (autoPay && !account) return setError("Pick the account it's paid from, so it can pay itself.");
    const category = bill?.category ?? (draft?.category && draft.category !== "Subscription" ? draft.category : categoryForSubscription(name));
    const look = lookupCategory("expense", category, custom);
    // Turning auto-pay on counts from today: earlier renewals stay as they are.
    const autoFields = autoPay && !bill?.autoPay ? { autoPay: true, autoPaySince: new Date().toISOString() } : { autoPay };
    const scheduleFields = {
      dueDay: schedule.dueDay,
      // Renewed on time up to today: the latest renewal counts as paid.
      lastPaidDate: dateInputToISO(toDateInput(schedule.last)),
      ...(cycle === "days" ? { everyDays: days } : {}),
    };
    const data = {
      name: name.trim(),
      amount: value,
      category,
      categoryEmoji: look.emoji,
      categoryColor: look.color,
      frequency: cycle,
      accountId: account?.id ?? "",
      accountName: account?.name ?? "",
      isActive: active,
      ...autoFields,
    };
    setSaving(true);
    try {
      if (bill) await updateUpcomingBill(bill.id, touched ? { ...data, ...scheduleFields } : data);
      else await addUpcomingBill({ ...data, ...scheduleFields, type: "subscription", createdAt: new Date().toISOString() });
      onDone();
    } catch (e) {
      console.error("Save subscription failed", e);
      setError("Couldn't save. Try again.");
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!bill || !window.confirm(`Delete ${bill.name}? Past payments stay in your entries.`)) return;
    setSaving(true);
    try {
      await deleteUpcomingBill(bill.id);
      onDone();
    } catch (e) {
      console.error("Delete subscription failed", e);
      setError("Couldn't delete. Try again.");
      setSaving(false);
    }
  };

  const late = next ? daysFrom(now, next) : 0;
  const when = late < 0 ? `${-late} ${late === -1 ? "day" : "days"} late` : late === 0 ? "today" : late === 1 ? "tomorrow" : `in ${late} days`;

  return (
    <div>
      <Field label="Name" htmlFor="sub-name">
        {!bill && picks.length > 0 && (
          <div className="no-scrollbar -mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-0.5" aria-label="Popular services">
            {picks.map((p) => (
              <Chip key={p.name} active={name === p.name} onClick={() => pick(p)} color={brandOf(p.name)?.bg}>
                {p.name}
              </Chip>
            ))}
          </div>
        )}
        <TextInput id="sub-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Netflix" autoComplete="off" />
      </Field>

      <div className="grid gap-x-3 sm:grid-cols-[1fr_1.4fr]">
        <Field label="Price" htmlFor="sub-amount">
          <MoneyInput id="sub-amount" value={amount} onChange={setAmount} placeholder="649" />
        </Field>
        <Field label="Renews every">
          <Segmented options={CYCLES} value={cycle} onChange={setCycle} size="sm" />
          {cycle === "days" && (
            <div className="mt-2 flex items-center gap-2 text-[13px] text-ink-2">
              <span>Every</span>
              <div className="w-[72px]">
                <TextInput
                  aria-label="Days a plan lasts"
                  inputMode="numeric"
                  value={every}
                  onChange={(e) => setEvery(e.target.value.replace(/\D/g, "").slice(0, 3))}
                  className="text-center"
                />
              </div>
              <span>days</span>
              <div className="no-scrollbar ml-auto flex gap-1 overflow-x-auto">
                {DAY_PLANS.map((n) => (
                  <Chip key={n} active={days === n} onClick={() => setEvery(String(n))}>
                    {n}
                  </Chip>
                ))}
              </div>
            </div>
          )}
        </Field>
      </div>

      <Field label="Renewal date" htmlFor="sub-date" hint="Any date you know works: the day you subscribed, last paid, or next renews.">
        <TextInput id="sub-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </Field>

      {next && (
        <div className="-mt-1 mb-4 flex items-center gap-3 rounded-2xl bg-accent-bg px-3.5 py-3" aria-live="polite">
          <CalendarCheck className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-ink">
              {late < 0 ? "Was due" : "Next renews"} {longDate(next)}
            </p>
            <p className={late < 0 ? "text-[12.5px] font-medium text-warning" : "text-[12.5px] text-ink-2"}>
              {when}
              {cost && ` · ${cost}`}
            </p>
          </div>
        </div>
      )}

      <Field label="Paid from" hint={accountId ? "Tap it again to leave it unset." : "Optional. Without it, you pick when paying."}>
        <AccountPicker accounts={accounts} value={accountId} onChange={(id) => setAccountId(id === accountId ? "" : id)} />
      </Field>
      <Toggle checked={autoPay} onChange={setAutoPay} label="Pays itself" hint="Auto-debit or auto-renew: logged from that account on each renewal." />
      {bill && <Toggle checked={active} onChange={setActive} label="Active" hint="Paused ones don't show as due." />}
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={bill ? remove : undefined} />
    </div>
  );
}
