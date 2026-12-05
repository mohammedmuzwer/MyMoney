import { useState } from "react";
import { addDoc, collection } from "firebase/firestore";
import { Plus } from "lucide-react";
import { db, auth } from "../lib/firebase";
import { useAppStore, defaultAccount, spendingAccount, type EntryMode, type EntryPreset } from "../lib/store";
import { createEntry, deleteEntry, updateEntry, addUpcomingBill, type EntryInput } from "../lib/transactions";
import { DEFAULT_EVERY_DAYS, recurringFromEntry } from "../lib/bills";
import { canonicalCategory, categoriesFor, lookupCategory, SWATCHES } from "../lib/categories";
import { dateInputToISO, isInvestment, toDateInput, txnDate } from "../lib/entries";
import { exactRupees, parseAmount } from "../lib/format";
import type { CategoryKind, Transaction, UpcomingBill } from "../lib/types";
import { AccountPicker, Chip, ErrorNote, Field, FormFooter, MoneyInput, Segmented, Select, Sheet, TextInput, Toggle } from "./ui";
import { INVESTMENT_CATEGORY, cardLimitLeft } from "../lib/wealthMath";
import { cx } from "./styles";

const MODES: { value: EntryMode; label: string }[] = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "invest", label: "Invest" },
  { value: "emi", label: "EMI / bill" },
  { value: "transfer", label: "Transfer" },
];

/** How often a repeating entry comes round again. */
const REPEATS: { value: UpcomingBill["frequency"]; label: string }[] = [
  { value: "monthly", label: "Every month" },
  { value: "quarterly", label: "Every 3 months" },
  { value: "yearly", label: "Every year" },
  { value: "days", label: "Every few days" },
];

const KIND: Record<Exclude<EntryMode, "transfer">, CategoryKind> = {
  expense: "expense",
  income: "income",
  invest: "invest",
  emi: "bill",
};

const DEFAULT_CATEGORY: Record<Exclude<EntryMode, "transfer">, string> = {
  expense: "Food",
  income: "Salary",
  invest: "Mutual Fund",
  emi: "Loan EMI",
};

const modeOf = (t: Transaction): EntryMode =>
  t.type === "income"
    ? "income"
    : t.type === "transfer"
    ? "transfer"
    : t.type === "emi"
    ? "emi"
    : isInvestment(t)
    ? "invest"
    : "expense";

/** The add / edit entry form. Opened from anywhere through the store. */
export default function EntryForm() {
  const { open, edit, preset } = useAppStore((s) => s.entryForm);
  const closeEntry = useAppStore((s) => s.closeEntry);
  return (
    <Sheet open={open} onClose={closeEntry} title={edit ? "Edit entry" : "Add entry"}>
      {/* Mounted fresh each time the sheet opens, so it starts from the right values. */}
      {open && <EntryFormBody edit={edit} preset={preset} onDone={closeEntry} />}
    </Sheet>
  );
}

function EntryFormBody({
  edit,
  preset,
  onDone,
}: {
  edit: Transaction | null;
  preset: EntryPreset | null;
  onDone: () => void;
}) {
  const accounts = useAppStore((s) => s.accounts);
  const labels = useAppStore((s) => s.labels);
  const custom = useAppStore((s) => s.categories);
  const investments = useAppStore((s) => s.investments);
  const primary = defaultAccount(accounts);
  const spending = spendingAccount(accounts);
  /** Expenses start from the spending account (e.g. PhonePe wallet); everything else from the main one. */
  const defaultFor = (m: EntryMode) => (m === "expense" ? spending : primary)?.id ?? "";

  const startMode: EntryMode = edit ? modeOf(edit) : preset?.mode ?? "expense";
  const [mode, setModeState] = useState<EntryMode>(startMode);
  const [amount, setAmount] = useState(edit ? String(edit.amount) : preset?.amount ? String(preset.amount) : "");
  const [category, setCategory] = useState(
    (edit ? canonicalCategory(edit.category) : undefined) ?? preset?.category ?? (startMode === "transfer" ? "Food" : DEFAULT_CATEGORY[startMode]),
  );
  const [accountId, setAccountIdState] = useState(edit?.accountId ?? preset?.accountId ?? defaultFor(startMode));
  // Once an account is picked by hand (or came with the entry), switching tabs keeps it.
  const [accountChosen, setAccountChosen] = useState(!!(edit?.accountId ?? preset?.accountId));
  const setAccountId = (id: string) => {
    setAccountIdState(id);
    setAccountChosen(true);
  };
  const [toAccountId, setToAccountId] = useState(
    // Top-ups go from the main account into the spending wallet, so that is the default.
    edit?.toAccountId ??
      preset?.toAccountId ??
      (spending && spending.id !== primary?.id ? spending.id : accounts.find((a) => a.id !== (edit?.accountId ?? primary?.id))?.id) ??
      "",
  );
  const [date, setDate] = useState(edit ? toDateInput(txnDate(edit)) : preset?.date ?? toDateInput(new Date()));
  const [note, setNote] = useState(edit?.note ?? preset?.note ?? "");
  const [chosenLabels, setChosenLabels] = useState<string[]>(edit?.labels ?? []);
  const [fixed, setFixed] = useState(edit ? edit.expenseType === "fixed" : false);
  const [repeat, setRepeat] = useState(false);
  const [repeatEvery, setRepeatEvery] = useState<UpcomingBill["frequency"]>("monthly");
  const [everyDays, setEveryDays] = useState(String(DEFAULT_EVERY_DAYS));
  const [autoPay, setAutoPay] = useState(false);
  /** Invest entries: the holding the money went into ("" = none). */
  const [investmentId, setInvestmentId] = useState(edit?.investmentId ?? "");
  const [newLabel, setNewLabel] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const setMode = (m: EntryMode) => {
    setModeState(m);
    if (!accountChosen) setAccountIdState(defaultFor(m));
    if (m !== "transfer") {
      const list = categoriesFor(KIND[m], custom);
      if (!list.some((c) => c.name === category)) setCategory(DEFAULT_CATEGORY[m]);
    }
    setError("");
  };

  const account = accounts.find((a) => a.id === accountId) ?? null;
  const toAccount = accounts.find((a) => a.id === toAccountId) ?? null;
  const categories = mode === "transfer" ? [] : categoriesFor(KIND[mode], custom);

  const toggleLabel = (name: string) =>
    setChosenLabels((cur) => (cur.includes(name) ? cur.filter((l) => l !== name) : [...cur, name]));

  const addLabel = async () => {
    const name = newLabel.trim();
    const user = auth.currentUser;
    if (!name || !user) return;
    if (!labels.some((l) => l.name.toLowerCase() === name.toLowerCase())) {
      await addDoc(collection(db, "users", user.uid, "labels"), {
        name,
        color: SWATCHES[labels.length % SWATCHES.length],
        createdAt: new Date().toISOString(),
      });
    }
    setChosenLabels((cur) => (cur.includes(name) ? cur : [...cur, name]));
    setNewLabel("");
  };

  const build = (): EntryInput | string => {
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) return "Enter an amount above ₹0.";
    if (!account) return mode === "income" ? "Pick the account the money went into." : "Pick an account.";
    const sameDay = edit && toDateInput(txnDate(edit)) === date;
    const base = {
      amount: Math.round(value * 100) / 100,
      date: sameDay ? edit.date : dateInputToISO(date),
      note: note.trim(),
      labels: chosenLabels,
      source: "account" as const,
      accountId: account.id,
      accountName: account.name,
      isRecurring: edit?.isRecurring ?? repeat,
      // Keep the link to the recurring payment it paid, if any.
      billId: edit?.billId,
    };
    if (mode === "transfer") {
      if (!toAccount) return "Pick the account the money went to.";
      if (toAccount.id === account.id) return "Pick two different accounts.";
      return {
        ...base,
        type: "transfer",
        category: "Transfer",
        categoryEmoji: "↔️",
        categoryColor: "#525b6b",
        toAccountId: toAccount.id,
        toAccountName: toAccount.name,
        expenseType: "fixed",
        isRecurring: false,
      };
    }
    const look = lookupCategory(KIND[mode], category, custom);
    return {
      ...base,
      type: mode,
      category,
      categoryEmoji: look.emoji,
      categoryColor: look.color,
      expenseType: mode === "expense" ? (fixed ? "fixed" : "variable") : "fixed",
      investmentId: mode === "invest" && investments.some((i) => i.id === investmentId) ? investmentId : undefined,
    };
  };

  /** Picking a holding also files the entry under its category (Mutual Fund, Gold…). */
  const pickHolding = (id: string) => {
    setInvestmentId(id);
    const inv = investments.find((i) => i.id === id);
    if (inv) setCategory(INVESTMENT_CATEGORY[inv.type] ?? "Other");
  };

  const save = async () => {
    const entry = build();
    if (typeof entry === "string") return setError(entry);
    const days = Number(everyDays);
    if (repeat && repeatEvery === "days" && !(Number.isInteger(days) && days >= 1 && days <= 366))
      return setError("Enter how many days apart it repeats, like 90.");
    const outflow = entry.type !== "income";
    if (
      !edit &&
      outflow &&
      account &&
      account.type !== "credit" &&
      account.balance < entry.amount &&
      !window.confirm(`${account.name} only has ${exactRupees(account.balance)}. Save anyway?`)
    )
      return;
    // A credit card can't go past its limit.
    const cardLeft = account ? cardLimitLeft(account) : null;
    if (
      !edit &&
      outflow &&
      account &&
      cardLeft !== null &&
      entry.amount > cardLeft &&
      !window.confirm(`${account.name} only has ${exactRupees(Math.max(0, cardLeft))} left of its limit. Save anyway?`)
    )
      return;
    setSaving(true);
    setError("");
    try {
      if (edit) {
        await updateEntry(edit, entry);
      } else {
        await createEntry(entry);
        if (repeat && entry.type !== "transfer" && entry.type !== "income") {
          await addUpcomingBill(recurringFromEntry(entry, { frequency: repeatEvery, everyDays: days, autoPay }));
        }
      }
      useAppStore.getState().showToast(edit ? "Changes saved" : "Saved");
      onDone();
    } catch (e) {
      console.error("Save entry failed", e);
      setError("Couldn't save. Check your connection and try again.");
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!edit || !window.confirm("Delete this entry? The amount goes back into the account.")) return;
    setSaving(true);
    try {
      await deleteEntry(edit);
      useAppStore.getState().showToast("Deleted");
      onDone();
    } catch (e) {
      console.error("Delete entry failed", e);
      setError("Couldn't delete. Try again.");
      setSaving(false);
    }
  };

  const accountLabel =
    mode === "income" ? "Received in" : mode === "transfer" ? "From" : mode === "invest" ? "Paid from" : "Paid from";

  return (
    <div>
      {preset?.notice && (
        <p
          className={cx(
            "mb-4 rounded-xl px-3 py-2 text-[13px] leading-snug",
            preset.notice.tone === "warn" ? "bg-expense-bg text-expense" : "bg-invest-bg text-invest",
          )}
        >
          {preset.notice.text}
        </p>
      )}
      <div className="mb-4">
        <Segmented options={MODES} value={mode} onChange={setMode} size="sm" />
      </div>

      <Field label="Amount" htmlFor="entry-amount">
        <MoneyInput id="entry-amount" big autoFocus value={amount} onChange={setAmount} placeholder="0" />
      </Field>

      {mode !== "transfer" && (
        <Field label="Category">
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <button
                key={c.name}
                type="button"
                aria-pressed={c.name === category}
                onClick={() => setCategory(c.name)}
                className={cx(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
                  c.name === category ? "border-primary bg-primary text-on-primary" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
                )}
              >
                <span aria-hidden="true">{c.emoji}</span>
                {c.name}
              </button>
            ))}
          </div>
        </Field>
      )}

      {mode === "invest" && investments.length > 0 && (
        <Field
          label="Add to holding (optional)"
          htmlFor="entry-holding"
          hint={investmentId ? "This amount is added to the holding's value in Wealth." : "Link it to grow that holding's value in Wealth."}
        >
          <Select id="entry-holding" value={investmentId} onChange={(e) => pickHolding(e.target.value)}>
            <option value="">Don't link to a holding</option>
            {[...investments]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
          </Select>
        </Field>
      )}

      <Field label={accountLabel}>
        <AccountPicker accounts={accounts} value={accountId} onChange={setAccountId} />
      </Field>
      {mode === "transfer" && (
        <Field label="To">
          <AccountPicker accounts={accounts} value={toAccountId} onChange={setToAccountId} exclude={accountId} />
        </Field>
      )}

      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label="Date" htmlFor="entry-date">
          <TextInput id="entry-date" type="date" value={date} max={toDateInput(new Date())} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label="Note" htmlFor="entry-note">
          <TextInput id="entry-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={mode === "income" ? "November salary" : "Lunch with team"} />
        </Field>
      </div>

      {mode === "expense" && (
        <Field label="Type" hint="Fixed costs repeat every month, like rent. Variable ones change.">
          <Segmented
            options={[
              { value: "variable", label: "Variable" },
              { value: "fixed", label: "Fixed" },
            ]}
            value={fixed ? "fixed" : "variable"}
            onChange={(v) => setFixed(v === "fixed")}
            size="sm"
          />
        </Field>
      )}

      {mode !== "transfer" && (
        <Field label="Labels">
          <div className="flex flex-wrap items-center gap-2">
            {labels.map((l) => (
              <Chip key={l.id} active={chosenLabels.includes(l.name)} onClick={() => toggleLabel(l.name)} color={l.color}>
                {l.name}
              </Chip>
            ))}
            <span className="inline-flex items-center gap-1">
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void addLabel())}
                placeholder="New label"
                aria-label="New label name"
                className="h-9 w-28 rounded-full border border-dashed border-line-strong bg-transparent px-3 text-[13px] placeholder:text-ink-3 focus:border-accent focus:outline-none"
              />
              {newLabel.trim() && (
                <button type="button" onClick={() => void addLabel()} aria-label="Add label" className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-2 text-ink">
                  <Plus className="h-4 w-4" />
                </button>
              )}
            </span>
          </div>
        </Field>
      )}

      {!edit && (mode === "expense" || mode === "emi" || mode === "invest") && (
        <>
          <Toggle
            checked={repeat}
            onChange={setRepeat}
            label="Repeats"
            hint="Adds it to recurring payments, so it shows when it's due again."
          />
          {repeat && (
            <div className="-mt-1 mb-4 rounded-2xl border border-line p-3 [&>*:last-child]:mb-0">
              <Field label="How often" htmlFor="entry-repeat">
                <Select id="entry-repeat" value={repeatEvery} onChange={(e) => setRepeatEvery(e.target.value as UpcomingBill["frequency"])}>
                  {REPEATS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {repeatEvery === "days" && (
                <Field label="Every how many days" htmlFor="entry-every" hint="Like a 90-day phone plan: next due that many days after this one.">
                  <TextInput id="entry-every" inputMode="numeric" value={everyDays} onChange={(e) => setEveryDays(e.target.value.replace(/\D/g, ""))} placeholder="90" />
                </Field>
              )}
              <Toggle
                checked={autoPay}
                onChange={setAutoPay}
                label="Pays itself"
                hint="An auto-debit or auto-recharge: logged from this account on each due date."
              />
            </div>
          )}
        </>
      )}

      <ErrorNote>{error}</ErrorNote>
      {/* Pinned to the sheet's very bottom edge (the negative offset cancels the
          sheet's bottom padding) so fields never show underneath the Save button. */}
      <div className="sticky -bottom-5 -mx-5 -mb-5 border-t border-line bg-surface px-5 pb-5 pt-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
        <FormFooter onSave={save} saving={saving} saveLabel={edit ? "Save changes" : "Save entry"} onDelete={edit ? remove : undefined} />
      </div>
    </div>
  );
}
