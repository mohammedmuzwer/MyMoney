import { useState } from "react";
import { useAppStore } from "../../lib/store";
import { addUpcomingBill, deleteUpcomingBill, updateUpcomingBill } from "../../lib/transactions";
import { canonicalCategory, categoriesFor, lookupCategory } from "../../lib/categories";
import { DEFAULT_EVERY_DAYS, nextCycleDate, onceDue, SUBSCRIPTION_CATEGORIES } from "../../lib/bills";
import { dateInputToISO, toDateInput } from "../../lib/entries";
import { parseAmount, shortDate } from "../../lib/format";
import type { UpcomingBill } from "../../lib/types";
import { ErrorNote, Field, FormFooter, MoneyInput, Segmented, Select, Sheet, TextInput, Toggle } from "../../components/ui";

type Kind = "bill" | "subscription" | "emi" | "sip" | "insurance";

const KINDS: { value: Kind; label: string }[] = [
  { value: "bill", label: "Bill" },
  { value: "subscription", label: "Subscription" },
  { value: "emi", label: "EMI" },
  { value: "sip", label: "SIP" },
  { value: "insurance", label: "Insurance" },
];

const kindOf = (b: Partial<UpcomingBill> | null): Kind =>
  !b
    ? "bill"
    : b.type === "emi" || b.type === "sip" || b.type === "insurance"
      ? b.type
      : b.type === "subscription" || (b.type === "bill" && SUBSCRIPTION_CATEGORIES.has(canonicalCategory(b.category ?? "")))
        ? "subscription"
        : "bill";

/**
 * Add or edit a recurring payment. `draft` fills in a new one (a
 * subscription spotted in your entries, or one added from Subscriptions).
 */
export function BillForm({ open, onClose, bill, draft }: { open: boolean; onClose: () => void; bill: UpcomingBill | null; draft?: Partial<UpcomingBill> }) {
  const sub = kindOf(bill ?? draft ?? null) === "subscription";
  const title = bill
    ? bill.frequency === "once"
      ? "Edit one-time payment"
      : sub
        ? "Edit subscription"
        : "Edit recurring payment"
    : sub
      ? "Add subscription"
      : "Add recurring payment";
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {open && <BillBody bill={bill} draft={draft} onDone={onClose} />}
    </Sheet>
  );
}

function BillBody({ bill, draft, onDone }: { bill: UpcomingBill | null; draft?: Partial<UpcomingBill>; onDone: () => void }) {
  const accounts = useAppStore((s) => s.accounts);
  const custom = useAppStore((s) => s.categories);
  const linked = !!(bill?.linkedLoanId || bill?.linkedInsuranceId || bill?.linkedInvestmentId);
  // What the form starts from: the payment being changed, else the draft.
  const init: Partial<UpcomingBill> | null = bill ?? draft ?? null;
  const [kind, setKind] = useState<Kind>(kindOf(init));
  const [name, setName] = useState(init?.name ?? "");
  const [amount, setAmount] = useState(init?.amount ? String(init.amount) : "");
  const [category, setCategory] = useState(init?.category ? canonicalCategory(init.category) : kind === "subscription" ? "Subscription" : "Rent");
  const [dueDay, setDueDay] = useState(String(init?.dueDay ?? 1));
  const [frequency, setFrequency] = useState<UpcomingBill["frequency"]>(init?.frequency ?? "monthly");
  const [accountId, setAccountId] = useState(init?.accountId ?? "");
  const [active, setActive] = useState(init?.isActive ?? true);
  const [everyDays, setEveryDays] = useState(String(init?.everyDays ?? DEFAULT_EVERY_DAYS));
  const storedLastPaid = bill?.lastPaidDate ? toDateInput(new Date(bill.lastPaidDate)) : "";
  const [lastPaid, setLastPaid] = useState(storedLastPaid || toDateInput(new Date()));
  const [autoPay, setAutoPay] = useState(init?.autoPay ?? false);
  const pickKind = (k: Kind) => {
    setKind(k);
    if (k === "subscription" && !SUBSCRIPTION_CATEGORIES.has(category)) setCategory("Subscription");
  };
  // A one-time payment's day: its own, else today.
  const [onceDate, setOnceDate] = useState(() => toDateInput((bill && onceDue(bill)) || new Date()));
  const days = Number(everyDays);
  const nextDue =
    frequency === "days" && Number.isInteger(days) && days >= 1 && lastPaid
      ? nextCycleDate({ frequency: "days", everyDays: days, lastPaidDate: dateInputToISO(lastPaid) } as UpcomingBill)
      : null;
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const billCategories = [
    ...categoriesFor("expense", custom).filter((c) => c.name !== "Other"),
    ...categoriesFor("bill", custom),
  ];
  const fixedCategory = kind === "emi" ? "Loan EMI" : kind === "sip" ? "Mutual Fund" : kind === "insurance" ? "Insurance" : null;
  const finalCategory = fixedCategory ?? category;

  const save = async () => {
    const value = parseAmount(amount);
    if (!name.trim()) return setError("Give it a name, e.g. House rent.");
    if (!Number.isFinite(value) || value <= 0) return setError("Enter the amount.");
    const account = accounts.find((a) => a.id === accountId);
    if (frequency === "days" && !(Number.isInteger(days) && days >= 1 && days <= 366))
      return setError("Enter how many days apart it repeats, like 90.");
    if (autoPay && frequency !== "daily" && !account) return setError("Pick the account it's paid from, so it can pay itself.");
    if (frequency === "once" && !onceDate) return setError("Pick the day it's due.");
    // Turning auto-pay on counts from today: earlier due dates stay as they are.
    const autoFields =
      frequency === "daily"
        ? {}
        : autoPay && !bill?.autoPay
        ? { autoPay: true, autoPaySince: new Date().toISOString() }
        : { autoPay };
    // Every-N-days payments count from the last payment's date.
    const cycleFields =
      frequency === "days"
        ? { everyDays: days, ...(lastPaid && lastPaid !== storedLastPaid ? { lastPaidDate: dateInputToISO(lastPaid) } : {}) }
        : {};
    const look = lookupCategory(kind === "sip" ? "invest" : (kind === "bill" || kind === "subscription") && !fixedCategory ? "expense" : "bill", finalCategory, custom);
    const data = {
      name: name.trim(),
      amount: value,
      category: finalCategory,
      categoryEmoji: look.emoji,
      categoryColor: look.color,
      dueDay: frequency === "once" ? Number(onceDate.split("-")[2]) : Number(dueDay),
      frequency,
      ...(frequency === "once" ? { startDate: dateInputToISO(onceDate) } : {}),
      type: kind,
      accountId: account?.id ?? "",
      accountName: account?.name ?? "",
      isActive: active,
      ...autoFields,
      ...cycleFields,
      // Already paid this time round (a spotted subscription): it isn't due again until the next one.
      ...(!bill && draft?.lastPaidDate && frequency !== "days" ? { lastPaidDate: draft.lastPaidDate } : {}),
    } satisfies Partial<UpcomingBill>;
    setSaving(true);
    try {
      if (bill) {
        // Name, amount and type of linked payments come from the loan / policy / SIP.
        await updateUpcomingBill(
          bill.id,
          linked ? { dueDay: data.dueDay, accountId: data.accountId, accountName: data.accountName, isActive: active, ...autoFields } : data,
        );
      } else {
        await addUpcomingBill({ ...data, createdAt: new Date().toISOString() });
      }
      onDone();
    } catch (e) {
      console.error("Save recurring payment failed", e);
      setError("Couldn't save. Try again.");
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!bill) return;
    const msg = linked
      ? `${bill.name} comes from Wealth. Delete it here and it returns next time that loan, policy or SIP is saved. Delete anyway?`
      : `Delete ${bill.name}? Past payments stay in your entries.`;
    if (!window.confirm(msg)) return;
    setSaving(true);
    try {
      await deleteUpcomingBill(bill.id);
      onDone();
    } catch (e) {
      console.error("Delete recurring payment failed", e);
      setError("Couldn't delete. Try again.");
      setSaving(false);
    }
  };

  return (
    <div>
      {linked ? (
        <p className="mb-4 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-ink-2">
          Linked to your {bill?.linkedLoanId ? "loan" : bill?.linkedInsuranceId ? "insurance policy" : "SIP"} in Wealth. Change its amount there.
        </p>
      ) : (
        <>
          <Field label="Kind">
            <Segmented options={KINDS} value={kind} onChange={pickKind} size="sm" />
          </Field>
          <div className="grid gap-x-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="bill-name">
              <TextInput id="bill-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "subscription" ? "Netflix" : "House rent"} autoFocus />
            </Field>
            <Field label="Amount" htmlFor="bill-amount">
              <MoneyInput id="bill-amount" value={amount} onChange={setAmount} placeholder={kind === "subscription" ? "649" : "15,000"} />
            </Field>
          </div>
          {!fixedCategory && (
            <Field label="Category" htmlFor="bill-cat">
              <Select id="bill-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                {billCategories.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </>
      )}
      <div className="grid gap-x-3 sm:grid-cols-2">
        {frequency === "once" && (
          <Field label="Due on" htmlFor="bill-once">
            <TextInput id="bill-once" type="date" value={onceDate} onChange={(e) => e.target.value && setOnceDate(e.target.value)} />
          </Field>
        )}
        {frequency !== "daily" && frequency !== "days" && frequency !== "once" && (
        <Field label="Due on" htmlFor="bill-due">
          <Select id="bill-due" value={dueDay} onChange={(e) => setDueDay(e.target.value)}>
            {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
              <option key={d} value={d}>
                Day {d}{d === "31" ? " (or month end)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        )}
        <Field label="Paid from" htmlFor="bill-account">
          <Select id="bill-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Ask when paying</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {!linked && (
        <Field label="Repeats" htmlFor="bill-repeats">
          <Select id="bill-repeats" value={frequency} onChange={(e) => setFrequency(e.target.value as UpcomingBill["frequency"])}>
            <option value="daily">Every day</option>
            <option value="monthly">Every month</option>
            <option value="quarterly">Every 3 months</option>
            <option value="yearly">Every year</option>
            <option value="days">Every few days</option>
            <option value="once">Just once</option>
          </Select>
        </Field>
      )}
      {frequency === "days" && (
        <div className="grid gap-x-3 sm:grid-cols-2">
          <Field label="Every how many days" htmlFor="bill-every">
            <TextInput id="bill-every" inputMode="numeric" value={everyDays} onChange={(e) => setEveryDays(e.target.value.replace(/\D/g, ""))} placeholder="90" />
          </Field>
          <Field label="Last paid on" htmlFor="bill-last" hint={nextDue ? `Next due ${shortDate(nextDue)} ${nextDue.getFullYear()}` : undefined}>
            <TextInput id="bill-last" type="date" value={lastPaid} max={toDateInput(new Date())} onChange={(e) => e.target.value && setLastPaid(e.target.value)} />
          </Field>
        </div>
      )}
      {frequency !== "daily" && (
        <Toggle
          checked={autoPay}
          onChange={setAutoPay}
          label="Pays itself"
          hint="An auto-debit or auto-recharge: logged from the account above on each due date."
        />
      )}
      <Toggle checked={active} onChange={setActive} label="Active" hint="Paused payments don't show as due." />
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={bill ? remove : undefined} />
    </div>
  );
}
