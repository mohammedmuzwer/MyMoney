import { useState } from "react";
import { useAppStore } from "../../lib/store";
import { addAccount, deleteAccount, setPrimaryAccount, setSpendingAccount, updateAccount } from "../../lib/transactions";
import { parseAmount } from "../../lib/format";
import { SWATCHES } from "../../lib/categories";
import type { Account, AccountType, AutoTopUp } from "../../lib/types";
import { AccountPicker, ColorPicker, ErrorNote, Field, FormFooter, MoneyInput, Segmented, Sheet, TextInput, Toggle } from "../../components/ui";

const TYPES: { value: AccountType; label: string }[] = [
  { value: "bank", label: "Bank" },
  { value: "upi", label: "UPI" },
  { value: "wallet", label: "Wallet" },
  { value: "cash", label: "Cash" },
  { value: "credit", label: "Credit card" },
];

/** Add or edit an account. */
export function AccountForm({
  open,
  onClose,
  account,
}: {
  open: boolean;
  onClose: () => void;
  account?: Account | null;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={account ? "Edit account" : "Add account"}>
      {open && <AccountFormBody account={account ?? null} onDone={onClose} />}
    </Sheet>
  );
}

function AccountFormBody({ account, onDone }: { account: Account | null; onDone: () => void }) {
  const accounts = useAppStore((s) => s.accounts);
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<AccountType>(account?.type ?? "bank");
  // Credit cards are entered as the amount owed and stored as a negative balance.
  const [balance, setBalance] = useState(
    account ? String(account.type === "credit" ? -account.balance : account.balance) : "",
  );
  const [limit, setLimit] = useState(account?.creditLimit ? String(account.creditLimit) : "");
  const [color, setColor] = useState(account?.color ?? SWATCHES[accounts.length % SWATCHES.length]);
  const [primary, setPrimary] = useState(account?.isPrimary ?? accounts.length === 0);
  const [spending, setSpending] = useState(account?.useForSpending ?? false);
  // Off for a backup or savings account: it stays out of Safe to spend.
  const [daily, setDaily] = useState(!account?.backup);
  // Auto top-up (wallets): "when it goes below ₹400, add ₹3,000 from SBI".
  const main = accounts.find((a) => a.isPrimary && a.id !== account?.id) ?? accounts.find((a) => a.id !== account?.id);
  const [topUpOn, setTopUpOn] = useState(!!account?.autoTopUp);
  const [topUpBelow, setTopUpBelow] = useState(String(account?.autoTopUp?.below ?? 400));
  const [topUpAmount, setTopUpAmount] = useState(String(account?.autoTopUp?.amount ?? 3000));
  const [topUpFrom, setTopUpFrom] = useState(account?.autoTopUp?.fromAccountId ?? main?.id ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) return setError("Give the account a name.");
    const value = balance.trim() === "" ? 0 : parseAmount(balance);
    if (!Number.isFinite(value)) return setError("Enter the balance as a number.");
    const stored = type === "credit" ? -Math.abs(value) : value;
    let creditLimit: number | null = null;
    if (type === "credit" && limit.trim() !== "") {
      creditLimit = parseAmount(limit);
      if (!(creditLimit > 0)) return setError("Enter the card's limit as a number, like 5,000.");
    }
    let autoTopUp: AutoTopUp | null = null;
    if (type === "wallet" && topUpOn) {
      const below = parseAmount(topUpBelow);
      const amount = parseAmount(topUpAmount);
      if (!(below > 0)) return setError("Enter the balance that starts a top-up, like 400.");
      if (!(amount > 0)) return setError("Enter how much each top-up adds, like 3,000.");
      if (!accounts.some((a) => a.id === topUpFrom && a.id !== account?.id)) return setError("Pick the account the top-up comes from.");
      autoTopUp = { below, amount, fromAccountId: topUpFrom };
    }
    // A card's dues always count: it can't be a backup.
    const backup = type !== "credit" && !daily;
    setSaving(true);
    try {
      if (account) {
        await updateAccount(account.id, { name: name.trim(), type, balance: stored, color, autoTopUp, creditLimit, backup });
        if (primary && !account.isPrimary) await setPrimaryAccount(account.id, accounts);
        if (spending !== !!account.useForSpending) await setSpendingAccount(spending ? account.id : null, accounts);
      } else {
        const ref = await addAccount({
          name: name.trim(),
          type,
          balance: stored,
          color,
          autoTopUp,
          creditLimit,
          backup,
          isPrimary: accounts.length === 0,
          createdAt: new Date().toISOString(),
        });
        if (primary && accounts.length > 0) {
          await setPrimaryAccount(ref.id, [...accounts, { id: ref.id } as Account]);
        }
        if (spending) await setSpendingAccount(ref.id, [...accounts, { id: ref.id }]);
      }
      onDone();
    } catch (e) {
      console.error("Save account failed", e);
      setError("Couldn't save the account. Try again.");
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!account) return;
    if (
      !window.confirm(
        `Delete ${account.name}? Its entries stay in your history, but its balance is no longer counted.`,
      )
    )
      return;
    setSaving(true);
    try {
      await deleteAccount(account.id);
      onDone();
    } catch (e) {
      console.error("Delete account failed", e);
      setError("Couldn't delete the account.");
      setSaving(false);
    }
  };

  return (
    <div>
      <Field label="Name" htmlFor="acc-name">
        <TextInput id="acc-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="HDFC Savings" autoFocus />
      </Field>
      <Field label="Type">
        <Segmented options={TYPES} value={type} onChange={setType} size="sm" />
      </Field>
      <Field
        label={type === "credit" ? "Amount owed now" : account ? "Balance" : "Current balance"}
        htmlFor="acc-balance"
        hint={
          account
            ? "Changing this corrects the balance without adding an entry."
            : type === "credit"
            ? "What you currently owe on the card."
            : "What's in the account today."
        }
      >
        <MoneyInput id="acc-balance" value={balance} onChange={setBalance} placeholder="0" />
      </Field>
      {type === "credit" && (
        <Field label="Credit limit" htmlFor="acc-limit" hint="Optional. Shows how much you can still spend, like ₹4,871 left of ₹5,000.">
          <MoneyInput id="acc-limit" value={limit} onChange={setLimit} placeholder="5,000" />
        </Field>
      )}
      <Field label="Colour">
        <ColorPicker value={color} onChange={setColor} />
      </Field>
      {!(account?.isPrimary) && accounts.length > 0 && (
        <Toggle checked={primary} onChange={setPrimary} label="Main account" hint="Picked first for income, investments and bills." />
      )}
      {type !== "credit" && (
        <Toggle
          checked={daily}
          onChange={setDaily}
          label="Count in daily spend"
          hint="Turn off for a backup or savings account. Its money, and what's paid from it, stay out of Safe to spend until you move some into an everyday account."
        />
      )}
      <Toggle
        checked={spending}
        onChange={setSpending}
        label="Pay expenses from this first"
        hint="New expenses start with this account picked, like a PhonePe or Paytm wallet you spend from."
      />
      {type === "wallet" && accounts.some((a) => a.id !== account?.id) && (
        <>
          <Toggle
            checked={topUpOn}
            onChange={setTopUpOn}
            label="Auto top-up"
            hint="Like PhonePe's: when the wallet goes low, it refills from another account. The app logs each one as a Top up."
          />
          {topUpOn && (
            <div className="mb-2 rounded-xl bg-surface-2 px-3 pt-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="When it goes below" htmlFor="acc-topup-below">
                  <MoneyInput id="acc-topup-below" value={topUpBelow} onChange={setTopUpBelow} placeholder="400" />
                </Field>
                <Field label="Top up with" htmlFor="acc-topup-amount">
                  <MoneyInput id="acc-topup-amount" value={topUpAmount} onChange={setTopUpAmount} placeholder="3,000" />
                </Field>
              </div>
              <Field label="From">
                <AccountPicker accounts={accounts} value={topUpFrom} onChange={setTopUpFrom} exclude={account?.id} />
              </Field>
            </div>
          )}
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={account ? remove : undefined} />
    </div>
  );
}
