import { useState } from "react";
import { useAppStore } from "../lib/store";
import { canonicalCategory, categoriesFor } from "../lib/categories";
import { budgetFor } from "../lib/budgetMath";
import { deleteBudget, saveBudget } from "../lib/budgets";
import { parseAmount, rupees } from "../lib/format";
import { ErrorNote, Field, FormFooter, MoneyInput, Select, Sheet } from "./ui";

/** Who the sheet is for: a category (tapped in Where it went), or null to pick one. */
export type BudgetTarget = { category: string | null } | null;

/** Set, change or remove a category's monthly budget. */
export function BudgetSheet({
  target,
  spentBy,
  monthName,
  onClose,
}: {
  target: BudgetTarget;
  spentBy: { name: string; amount: number }[];
  monthName: string;
  onClose: () => void;
}) {
  const title = target?.category ? `${target.category} budget` : "Add a budget";
  return (
    <Sheet open={!!target} onClose={onClose} title={title}>
      {target && <BudgetBody given={target.category} spentBy={spentBy} monthName={monthName} onDone={onClose} />}
    </Sheet>
  );
}

function BudgetBody({
  given,
  spentBy,
  monthName,
  onDone,
}: {
  given: string | null;
  spentBy: { name: string; amount: number }[];
  monthName: string;
  onDone: () => void;
}) {
  const budgets = useAppStore((s) => s.budgets);
  const custom = useAppStore((s) => s.categories);
  const choices = categoriesFor("expense", custom).filter((c) => !budgetFor(budgets, c.name));
  const [category, setCategory] = useState(given ?? choices[0]?.name ?? "");
  const existing = budgetFor(budgets, category);
  const [amount, setAmount] = useState(existing ? String(existing.amount) : "");
  const [error, setError] = useState("");
  const spent = spentBy.find((r) => r.name === canonicalCategory(category))?.amount ?? 0;

  const save = () => {
    const value = parseAmount(amount);
    if (!category) return setError("Pick a category.");
    if (!(value > 0)) return setError("Enter the budget for a month, like 6,000.");
    saveBudget(canonicalCategory(category), Math.round(value * 100) / 100, existing);
    onDone();
  };
  const remove = () => {
    if (existing) deleteBudget(existing);
    onDone();
  };

  return (
    <>
      {!given && (
        <Field label="Category" htmlFor="budget-category">
          <Select id="budget-category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {choices.map((c) => (
              <option key={c.name} value={c.name}>
                {c.emoji} {c.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field
        label="Budget for each month"
        htmlFor="budget-amount"
        hint={spent > 0 ? `${rupees(spent)} spent on ${category} in ${monthName} so far.` : `Nothing spent on ${category} in ${monthName} yet.`}
      >
        <MoneyInput id="budget-amount" big value={amount} onChange={setAmount} placeholder="6,000" />
      </Field>
      <p className="mb-4 text-[13px] leading-relaxed text-ink-3">
        This month shows what's left, and turns amber once 85% is spent.
      </p>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saveLabel={existing ? "Save" : "Set budget"} onDelete={existing ? remove : undefined} />
    </>
  );
}
