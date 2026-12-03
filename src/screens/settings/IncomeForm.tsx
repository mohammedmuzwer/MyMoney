import { useState } from "react";
import { defaultAccount, useAppStore } from "../../lib/store";
import { addIncomeSource, deleteIncomeSource, updateIncomeSource } from "../../lib/transactions";
import { parseAmount } from "../../lib/format";
import type { IncomeSource } from "../../lib/types";
import { ErrorNote, Field, FormFooter, MoneyInput, Select, Sheet, TextInput } from "../../components/ui";

/**
 * Add or edit regular income (a salary): what comes in every month and on
 * which day. The Next months forecast counts it; it doesn't log anything.
 */
export function IncomeForm({
  open,
  onClose,
  income,
  suggest,
}: {
  open: boolean;
  onClose: () => void;
  income: IncomeSource | null;
  /** Starting values for a new one, e.g. from the salary logged this month. */
  suggest?: Partial<IncomeSource> | null;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={income ? "Edit regular income" : "Add regular income"}>
      {open && <IncomeBody income={income} suggest={suggest ?? null} onDone={onClose} />}
    </Sheet>
  );
}

function IncomeBody({ income, suggest, onDone }: { income: IncomeSource | null; suggest: Partial<IncomeSource> | null; onDone: () => void }) {
  const accounts = useAppStore((s) => s.accounts);
  const incomes = useAppStore((s) => s.incomes);
  const from = income ?? suggest;
  const [name, setName] = useState(from?.name ?? "Salary");
  const [amount, setAmount] = useState(from?.amount ? String(from.amount) : "");
  const [day, setDay] = useState(String(from?.creditDay ?? 1));
  const [accountId, setAccountId] = useState(from?.accountId || defaultAccount(accounts)?.id || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const value = parseAmount(amount);
    if (!name.trim()) return setError("Give it a name, e.g. Salary.");
    if (!Number.isFinite(value) || value <= 0) return setError("Enter how much comes in each month.");
    const account = accounts.find((a) => a.id === accountId);
    const data = {
      name: name.trim(),
      amount: value,
      frequency: "monthly" as const,
      creditDay: Number(day),
      accountId: account?.id ?? "",
      accountName: account?.name ?? "",
    };
    setSaving(true);
    try {
      if (income) await updateIncomeSource(income.id, data);
      else {
        const first = incomes.length === 0;
        await addIncomeSource({ ...data, type: first ? "primary" : "side", isPrimary: first, createdAt: new Date().toISOString() });
      }
      onDone();
    } catch (e) {
      console.error("Save income failed", e);
      setError("Couldn't save. Try again.");
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!income) return;
    if (!window.confirm(`Stop counting ${income.name} in the forecast? Salary entries you've logged stay.`)) return;
    setSaving(true);
    try {
      await deleteIncomeSource(income.id);
      onDone();
    } catch (e) {
      console.error("Delete income failed", e);
      setError("Couldn't delete. Try again.");
      setSaving(false);
    }
  };

  return (
    <div>
      <p className="mb-4 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-ink-2">
        Counted every month in <span className="font-medium text-ink">Next months</span> on This month. Log it as an entry when it
        actually comes in.
      </p>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="income-name">
          <TextInput id="income-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Salary" autoFocus={!income} />
        </Field>
        <Field label="Each month" htmlFor="income-amount">
          <MoneyInput id="income-amount" value={amount} onChange={setAmount} placeholder="50,000" />
        </Field>
        <Field label="Comes on" htmlFor="income-day">
          <Select id="income-day" value={day} onChange={(e) => setDay(e.target.value)}>
            {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
              <option key={d} value={d}>
                Day {d}
                {d === "31" ? " (or month end)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Into" htmlFor="income-account">
          <Select id="income-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={income ? remove : undefined} />
    </div>
  );
}
