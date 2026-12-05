import { useState } from "react";
import { defaultAccount, useAppStore } from "../lib/store";
import { deleteEntry, saveWithdrawal } from "../lib/transactions";
import { dateInputToISO, toDateInput, txnDate } from "../lib/entries";
import { withCutUndone } from "../lib/wealthMath";
import { parseAmount, rupees } from "../lib/format";
import type { Investment, Transaction } from "../lib/types";
import { AccountPicker, ErrorNote, Field, FormFooter, MoneyInput, Select, Sheet, TextInput } from "./ui";

/** Take money out of an investment (sold or redeemed) into an account. Opened from a holding, or by tapping the entry. */
export default function WithdrawSheet() {
  const { open, edit, investmentId } = useAppStore((s) => s.withdrawForm);
  const close = useAppStore((s) => s.closeWithdraw);
  return (
    <Sheet open={open} onClose={close} title={edit ? "Money taken out" : "Take money out"}>
      {open && <WithdrawBody edit={edit} startId={investmentId} onDone={close} />}
    </Sheet>
  );
}

function WithdrawBody({ edit, startId, onDone }: { edit: Transaction | null; startId: string | null; onDone: () => void }) {
  const investments = useAppStore((s) => s.investments);
  const allAccounts = useAppStore((s) => s.accounts);
  // The money lands in a bank account or wallet, not on a credit card.
  const accounts = allAccounts.filter((a) => a.type !== "credit");
  const [holdingId, setHoldingId] = useState(edit?.investmentId ?? startId ?? "");
  const [amount, setAmount] = useState(edit ? String(edit.amount) : "");
  const [accountId, setAccountId] = useState(edit?.accountId ?? defaultAccount(accounts)?.id ?? "");
  const [date, setDate] = useState(edit ? toDateInput(txnDate(edit)) : toDateInput(new Date()));
  const [note, setNote] = useState(edit?.note ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // What the holding is worth to take out of: with this withdrawal put back, when changing it.
  const asItWas = (inv: Investment) => (edit?.taken && edit.investmentId === inv.id ? withCutUndone(inv, edit.taken) : inv);
  const choices = [...investments]
    .filter((i) => (i.currentValue ?? 0) > 0 || i.id === holdingId)
    .sort((a, b) => a.name.localeCompare(b.name));
  const found = investments.find((i) => i.id === holdingId);
  const holding = found ? asItWas(found) : null;
  const worth = holding?.currentValue ?? 0;
  const value = parseAmount(amount);
  const account = accounts.find((a) => a.id === accountId) ?? null;

  const hint = !holding
    ? undefined
    : Number.isFinite(value) && value >= worth && worth > 0
      ? `That's all of it: ${holding.name} goes to ₹0.`
      : `${holding.name} is worth ${rupees(worth)} now.`;

  const save = async () => {
    if (!holding) return setError("Pick the investment the money came out of.");
    if (!Number.isFinite(value) || value <= 0) return setError("Enter the amount you got, above ₹0.");
    if (!account) return setError("Pick the account the money went into.");
    const sameDay = edit && toDateInput(txnDate(edit)) === date;
    setSaving(true);
    setError("");
    try {
      await saveWithdrawal(
        {
          investmentId: holding.id,
          amount: Math.round(value * 100) / 100,
          account,
          date: sameDay ? edit.date : dateInputToISO(date),
          note: note.trim(),
        },
        edit ?? undefined,
      );
      onDone();
    } catch (e) {
      console.error("Save withdrawal failed", e);
      setError("Couldn't save. Check your connection and try again.");
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!edit) return;
    const name = found?.name ?? "the investment";
    if (!window.confirm(`Delete this? The money comes off ${edit.accountName ?? "the account"} and goes back into ${name}.`)) return;
    setSaving(true);
    try {
      await deleteEntry(edit);
      onDone();
    } catch (e) {
      console.error("Delete withdrawal failed", e);
      setError("Couldn't delete. Try again.");
      setSaving(false);
    }
  };

  if (investments.length === 0) {
    return <p className="py-4 text-[14px] text-ink-2">Add an investment in Wealth first.</p>;
  }

  return (
    <div>
      <Field label="From" htmlFor="withdraw-holding">
        <Select id="withdraw-holding" value={holdingId} onChange={(e) => setHoldingId(e.target.value)}>
          {!holdingId && <option value="">Pick an investment</option>}
          {choices.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {rupees(asItWas(i).currentValue ?? 0)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Amount you got" htmlFor="withdraw-amount" hint={hint}>
        <MoneyInput id="withdraw-amount" big autoFocus={!edit} value={amount} onChange={setAmount} placeholder="0" />
      </Field>
      <Field label="Into">
        <AccountPicker accounts={accounts} value={accountId} onChange={setAccountId} />
      </Field>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label="Date" htmlFor="withdraw-date">
          <TextInput id="withdraw-date" type="date" value={date} max={toDateInput(new Date())} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label="Note" htmlFor="withdraw-note">
          <TextInput id="withdraw-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Redeemed for the trip" />
        </Field>
      </div>
      <p className="mb-4 text-[13px] leading-relaxed text-ink-3">
        The investment's value, money put in and units come down by the share you took out, so its gain % stays the same. It isn't counted as income.
      </p>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={() => void save()} saving={saving} saveLabel={edit ? "Save changes" : "Take out"} onDelete={edit ? () => void remove() : undefined} />
    </div>
  );
}
