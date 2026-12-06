import { useState } from "react";
import { useAppStore } from "../lib/store";
import { markBillPaid } from "../lib/transactions";
import { rupees } from "../lib/format";
import type { BillInMonth } from "../lib/bills";
import { AccountPicker, Sheet } from "./ui";

/**
 * Mark a payment paid: from its own account, or, when it has none (or that
 * account has gone), after asking which one. Put `sheet` in the page; that's
 * where the question is asked.
 */
export function useMarkPaid() {
  const accounts = useAppStore((s) => s.accounts);
  const [paying, setPaying] = useState<BillInMonth | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const pay = async (item: BillInMonth, accountId?: string) => {
    const acc = accounts.find((a) => a.id === (accountId ?? item.bill.accountId));
    if (!acc) return setPaying(item);
    setBusyId(item.bill.id);
    setError("");
    try {
      await markBillPaid(item.bill, acc, item.due, item.spent > 0 ? item.left : undefined);
      setPaying(null);
      useAppStore.getState().showToast("Marked paid");
    } catch (e) {
      console.error("Mark paid failed", e);
      setError("Couldn't mark it paid. Try again.");
    } finally {
      setBusyId(null);
    }
  };

  const sheet = (
    <Sheet open={!!paying} onClose={() => setPaying(null)} title="Paid from which account?">
      {paying && (
        <>
          <p className="mb-3 text-sm text-ink-2">
            {paying.bill.name} · {rupees(paying.spent > 0 ? paying.left : paying.amount)}. It'll be remembered for next time.
          </p>
          <AccountPicker accounts={accounts} value="" onChange={(id) => void pay(paying, id)} />
        </>
      )}
    </Sheet>
  );

  return { pay, busyId, error, sheet };
}
