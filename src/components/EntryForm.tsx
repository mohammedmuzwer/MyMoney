import { useEffect, useMemo, useRef, useState } from "react";
import { addDoc, collection } from "firebase/firestore";
import { CalendarClock, ChevronDown, ChevronUp, History, Plus, Sparkles, X } from "lucide-react";
import { db, auth } from "../lib/firebase";
import { useAppStore, defaultAccount, spendingAccount, type EntryMode, type EntryPreset } from "../lib/store";
import { createEntry, deleteEntry, updateEntry, addUpcomingBill, inBackground, type EntryInput } from "../lib/transactions";
import { addCategory } from "../lib/labels";
import { categoryChips, categoryUse, entryMode, learnedCategory } from "../lib/categoryUse";
import { useCategoryHistory, useMonthEntries } from "../lib/hooks";
import { clearDraft, draftWorthKeeping, readDraft, writeDraft, type EntryDraft } from "../lib/entryDraft";
import { DEFAULT_EVERY_DAYS, recurringFromEntry } from "../lib/bills";
import { canonicalCategory, categoriesFor, lookupCategory, SWATCHES } from "../lib/categories";
import { dateInputToISO, toDateInput, txnDate } from "../lib/entries";
import { exactRupees, parseAmount, shortDate } from "../lib/format";
import type { CategoryKind, CustomCategory, Transaction, UpcomingBill } from "../lib/types";
import { CategoryGlyph } from "./CategoryIcon";
import { categoryInk } from "../lib/categoryIcons";
import { AccountPicker, Chip, ErrorNote, Field, FormFooter, IconButton, MoneyInput, Segmented, Select, Sheet, TextInput, Toggle } from "./ui";
import { INVESTMENT_CATEGORY, cardLimitLeft } from "../lib/wealthMath";
import { cx } from "./styles";

const MODES: { value: EntryMode; label: string }[] = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "invest", label: "Invest" },
  { value: "emi", label: "EMI / bill" },
  { value: "transfer", label: "Transfer" },
];

/** Where an entry dated ahead waits: Due "this month", "for March", "for January 2027". */
const dueWhen = (date: string, now = new Date()) => {
  const [y, m] = date.split("-").map(Number);
  if (y === now.getFullYear() && m - 1 === now.getMonth()) return "this month";
  return `for ${new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", ...(y !== now.getFullYear() ? { year: "numeric" } : {}) })}`;
};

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

const modeOf = (t: Transaction): EntryMode => entryMode(t);

/** The add / edit entry form. Opened from anywhere through the store. */
export default function EntryForm() {
  const { open, edit, preset } = useAppStore((s) => s.entryForm);
  const closeEntry = useAppStore((s) => s.closeEntry);
  // Start fresh: the form mounts again, empty.
  const [round, setRound] = useState(0);
  /** Closed without saving (×, a tap outside, a pull down): say a new entry was kept. */
  const dismiss = () => {
    if (!edit && readDraft(useAppStore.getState().user?.uid)) useAppStore.getState().showToast("Kept as a draft");
    closeEntry();
  };
  return (
    <Sheet open={open} onClose={dismiss} title={edit ? "Edit entry" : "Add entry"}>
      {/* Mounted fresh each time the sheet opens, so it starts from the right values. */}
      {open && <EntryFormBody key={round} edit={edit} preset={preset} onDone={closeEntry} onFresh={() => setRound((r) => r + 1)} />}
    </Sheet>
  );
}

function EntryFormBody({
  edit,
  preset,
  onDone,
  onFresh,
}: {
  edit: Transaction | null;
  preset: EntryPreset | null;
  onDone: () => void;
  /** Drop the draft and start the form over, empty. */
  onFresh: () => void;
}) {
  const accounts = useAppStore((s) => s.accounts);
  const uid = useAppStore((s) => s.user?.uid);
  // The new entry left unsaved last time, when opened plainly with + (not to
  // change an entry, or filled in from a bank message).
  const [draft] = useState(() => (edit || (preset && Object.keys(preset).length > 0) ? null : readDraft(uid)));
  /** One of your accounts still, or nothing. */
  const stillThere = (id: string | undefined) => (id && accounts.some((a) => a.id === id) ? id : undefined);
  const labels = useAppStore((s) => s.labels);
  const stored = useAppStore((s) => s.categories);
  // Categories added from this form show (and save with their icon) straight
  // away, before the saved list catches up.
  const [fresh, setFresh] = useState<CustomCategory[]>([]);
  const custom = [...stored, ...fresh.filter((f) => !stored.some((c) => c.kind === f.kind && c.name === f.name))];
  const investments = useAppStore((s) => s.investments);
  const primary = defaultAccount(accounts);
  const spending = spendingAccount(accounts);
  /** Expenses start from the spending account (e.g. PhonePe wallet); everything else from the main one. */
  const defaultFor = (m: EntryMode) => (m === "expense" ? spending : primary)?.id ?? "";

  const startMode: EntryMode = edit ? modeOf(edit) : draft?.mode ?? preset?.mode ?? "expense";
  const [mode, setModeState] = useState<EntryMode>(startMode);
  const [amount, setAmount] = useState(edit ? String(edit.amount) : draft ? draft.amount : preset?.amount ? String(preset.amount) : "");
  const [category, setCategory] = useState(
    (edit ? canonicalCategory(edit.category) : undefined) ?? draft?.category ?? preset?.category ?? (startMode === "transfer" ? "Food" : DEFAULT_CATEGORY[startMode]),
  );
  // Picked by hand (or the entry's own, when changing one): the note no longer picks it.
  const [categoryChosen, setCategoryChosen] = useState(!!edit || !!draft?.categoryChosen);
  /** The category a note's pick replaced, to go back to if the note stops matching. */
  const [beforeLearned, setBeforeLearned] = useState<string | null>(null);
  const pickCategory = (name: string) => {
    setCategory(name);
    setCategoryChosen(true);
    setBeforeLearned(null);
  };
  const [accountId, setAccountIdState] = useState(edit?.accountId ?? stillThere(draft?.accountId) ?? preset?.accountId ?? defaultFor(startMode));
  // Once an account is picked by hand (or came with the entry), switching tabs keeps it.
  const [accountChosen, setAccountChosen] = useState(!!(edit?.accountId ?? preset?.accountId) || (!!draft?.accountChosen && !!stillThere(draft.accountId)));
  const setAccountId = (id: string) => {
    setAccountIdState(id);
    setAccountChosen(true);
  };
  const [toAccountId, setToAccountId] = useState(
    // Top-ups go from the main account into the spending wallet, so that is the default.
    edit?.toAccountId ??
      stillThere(draft?.toAccountId) ??
      preset?.toAccountId ??
      (spending && spending.id !== primary?.id ? spending.id : accounts.find((a) => a.id !== (edit?.accountId ?? primary?.id))?.id) ??
      "",
  );
  const [date, setDate] = useState(edit ? toDateInput(txnDate(edit)) : draft?.date ?? preset?.date ?? toDateInput(new Date()));
  const [note, setNote] = useState(edit?.note ?? draft?.note ?? preset?.note ?? "");
  const [chosenLabels, setChosenLabels] = useState<string[]>(edit?.labels ?? draft?.labels ?? []);
  const [fixed, setFixed] = useState(edit ? edit.expenseType === "fixed" : draft?.fixed ?? false);
  const [repeat, setRepeat] = useState(draft?.repeat ?? false);
  const [repeatEvery, setRepeatEvery] = useState<UpcomingBill["frequency"]>(draft?.repeatEvery ?? "monthly");
  const [everyDays, setEveryDays] = useState(draft?.everyDays ?? String(DEFAULT_EVERY_DAYS));
  const [autoPay, setAutoPay] = useState(draft?.autoPay ?? false);
  /** Invest entries: the holding the money went into ("" = none). */
  const [investmentId, setInvestmentId] = useState(
    edit?.investmentId ?? (draft && investments.some((i) => i.id === draft.investmentId) ? draft.investmentId : ""),
  );

  // A new entry is kept as you go, so closing without saving doesn't lose it.
  /** Saved, or started over: stop keeping it. */
  const finished = useRef(false);
  /** A draft was brought back or kept this time, so emptying the form clears it. */
  const kept = useRef(!!draft);
  useEffect(() => {
    if (edit || !uid || finished.current) return;
    const today = toDateInput(new Date());
    const d: EntryDraft = {
      uid,
      savedAt: Date.now(),
      mode,
      amount,
      category,
      categoryChosen,
      accountId,
      accountChosen,
      toAccountId,
      date: date === today ? null : date,
      note,
      labels: chosenLabels,
      fixed,
      repeat,
      repeatEvery,
      everyDays,
      autoPay,
      investmentId,
    };
    if (draftWorthKeeping(d)) {
      writeDraft(d);
      kept.current = true;
    } else if (kept.current) clearDraft();
  }, [edit, uid, mode, amount, category, categoryChosen, accountId, accountChosen, toAccountId, date, note, chosenLabels, fixed, repeat, repeatEvery, everyDays, autoPay, investmentId]);
  const startFresh = () => {
    finished.current = true;
    clearDraft();
    onFresh();
  };
  const [newLabel, setNewLabel] = useState("");
  // The categories picked most show; the rest fold away behind More.
  const history = useCategoryHistory();
  // The history is read once a day; this month's entries, kept live, add today's.
  const [thisYear, thisMonth] = useMemo(() => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth()];
  }, []);
  const monthSoFar = useMonthEntries(thisYear, thisMonth);
  const pool = useMemo(() => {
    const byId = new Map((history ?? []).map((t) => [t.id, t]));
    for (const t of monthSoFar ?? []) byId.set(t.id, t);
    return [...byId.values()];
  }, [history, monthSoFar]);
  const [allCategories, setAllCategories] = useState(false);
  /** A category being added right here: its icon and name. */
  const [newCategory, setNewCategory] = useState<{ emoji: string; name: string } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  /** The category earlier entries with this note were filed under, if it's one you can pick on this tab. */
  const learnFor = (m: EntryMode, text: string) => {
    if (m === "transfer" || categoryChosen || !text.trim()) return undefined;
    const found = learnedCategory(pool, m, text);
    return found && categoriesFor(KIND[m], custom).some((c) => c.name === found.category) ? found : undefined;
  };
  /** Typing a note files the entry the way you filed that note before ("Swiggy" → Food). */
  const changeNote = (text: string) => {
    setNote(text);
    if (categoryChosen || mode === "transfer") return;
    const found = learnFor(mode, text);
    if (found) {
      if (beforeLearned === null) setBeforeLearned(category);
      setCategory(found.category);
    } else if (beforeLearned !== null) {
      setCategory(beforeLearned);
      setBeforeLearned(null);
    }
  };

  const setMode = (m: EntryMode) => {
    setModeState(m);
    if (!accountChosen) setAccountIdState(defaultFor(m));
    setBeforeLearned(null);
    if (m !== "transfer") {
      const list = categoriesFor(KIND[m], custom);
      const found = learnFor(m, note);
      if (found) setCategory(found.category);
      else if (!list.some((c) => c.name === category)) setCategory(DEFAULT_CATEGORY[m]);
    }
    setError("");
  };

  const account = accounts.find((a) => a.id === accountId) ?? null;
  const toAccount = accounts.find((a) => a.id === toAccountId) ?? null;
  const categories = mode === "transfer" ? [] : categoriesFor(KIND[mode], custom);
  const use = useMemo(() => (mode === "transfer" ? new Map() : categoryUse(history ?? [], mode)), [history, mode]);
  const chips = categoryChips(categories, use, category, allCategories);
  // A few hundred notes to look through: quick enough on every key press.
  const learnedNow = learnFor(mode, note);
  const learned = learnedNow?.category === category ? learnedNow : undefined;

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

  /** Adds the category typed in (or picks the one it matches) and files the entry under it. */
  const addNewCategory = () => {
    if (!newCategory || mode === "transfer") return;
    const name = newCategory.name.replace(/\s+/g, " ").trim();
    if (!name) return;
    const kind = KIND[mode];
    const existing = categoriesFor(kind, custom).find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      pickCategory(existing.name);
      setNewCategory(null);
      return;
    }
    const emoji = newCategory.emoji.trim() || "🏷️";
    const color = SWATCHES[custom.length % SWATCHES.length];
    inBackground(addCategory(kind, name, emoji, color), `The category ${name}`);
    setFresh((cur) => [...cur, { id: `new:${kind}:${name}`, kind, name, emoji, color, createdAt: new Date().toISOString() }]);
    pickCategory(name);
    setNewCategory(null);
  };

  // A new expense, EMI or investment dated after today isn't logged yet: it
  // waits under Due until it's marked paid (repeating ones start that day).
  const today = toDateInput(new Date());
  const canSchedule = !edit && (mode === "expense" || mode === "emi" || mode === "invest");
  const later = canSchedule && date > today;
  /** Latest date it can have: today, or the later date an older entry already has. */
  const ownDate = edit ? toDateInput(txnDate(edit)) : "";
  const latest = ownDate > today ? ownDate : today;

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
    if (inv) pickCategory(INVESTMENT_CATEGORY[inv.type] ?? "Other");
  };

  const save = async () => {
    const entry = build();
    if (typeof entry === "string") return setError(entry);
    const days = Number(everyDays);
    if (repeat && repeatEvery === "days" && !(Number.isInteger(days) && days >= 1 && days <= 366))
      return setError("Enter how many days apart it repeats, like 90.");
    if (date > latest && !canSchedule) return setError("Pick today or an earlier date.");
    // Nothing leaves the account until it's paid, so there's no balance to check yet.
    const outflow = entry.type !== "income" && !later;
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
      } else if (later) {
        await addUpcomingBill(
          recurringFromEntry(entry, repeat ? { frequency: repeatEvery, everyDays: days, autoPay } : { frequency: "once" }),
        );
      } else {
        await createEntry(entry);
        if (repeat && entry.type !== "transfer" && entry.type !== "income") {
          await addUpcomingBill(recurringFromEntry(entry, { frequency: repeatEvery, everyDays: days, autoPay }));
        }
      }
      if (!edit) {
        finished.current = true;
        clearDraft();
      }
      useAppStore.getState().showToast(edit ? "Changes saved" : later ? `Added to Due ${dueWhen(date)}` : "Saved");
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
      {draft && (
        <div className="animate-fade mb-4 flex items-center gap-2 rounded-xl bg-accent-bg py-1.5 pl-3 pr-1.5 text-[13px] text-accent">
          <History className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 leading-snug">Picked up your unsaved entry</span>
          <button type="button" onClick={startFresh} className="shrink-0 rounded-full px-2.5 py-1.5 font-semibold transition-colors hover:bg-surface active:bg-surface">
            Start fresh
          </button>
        </div>
      )}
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
            {chips.chips.map((c) => (
              <button
                key={c.name}
                type="button"
                aria-pressed={c.name === category}
                onClick={() => pickCategory(c.name)}
                className={cx(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors",
                  c.name === category ? "border-primary bg-primary text-on-primary" : "border-line text-ink-2 hover:border-line-strong hover:text-ink",
                )}
              >
                <CategoryGlyph name={c.name} emoji={c.emoji} size={15} style={c.name === category ? undefined : { color: categoryInk(c.color) }} />
                {c.name}
              </button>
            ))}
            {chips.foldable && (
              <button
                type="button"
                onClick={() => setAllCategories((v) => !v)}
                aria-expanded={allCategories}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-surface-2 px-3 text-[13px] font-medium text-ink-2 transition-[background-color,color,transform] duration-150 hover:text-ink active:scale-[0.97]"
              >
                {allCategories ? (
                  <>
                    <ChevronUp className="h-4 w-4" />
                    Fewer
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-4 w-4" />
                    {chips.folded} more
                  </>
                )}
              </button>
            )}
            {!newCategory && (!chips.foldable || allCategories) && (
              <button
                type="button"
                onClick={() => setNewCategory({ emoji: "", name: "" })}
                className="inline-flex h-9 items-center gap-1 rounded-full border border-dashed border-line-strong px-3 text-[13px] font-medium text-ink-2 transition-[border-color,color,transform] duration-150 hover:border-accent hover:text-ink active:scale-[0.97]"
              >
                <Plus className="h-4 w-4" />
                New
              </button>
            )}
          </div>
          {newCategory && (
            <div className="mt-2.5 flex items-center gap-2">
              <input
                value={newCategory.emoji}
                onChange={(e) => setNewCategory({ ...newCategory, emoji: e.target.value })}
                placeholder="🏷️"
                maxLength={4}
                aria-label="Icon for the new category (an emoji)"
                className="h-11 w-12 shrink-0 rounded-full border border-line bg-surface text-ink placeholder:text-ink-3 transition-[border-color,box-shadow] focus:border-accent focus:outline-none focus:ring-4 focus:ring-[var(--focus-ring)] text-center text-lg"
              />
              <input
                autoFocus
                value={newCategory.name}
                onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addNewCategory();
                  } else if (e.key === "Escape") {
                    // Closes just this, not the whole form.
                    e.stopPropagation();
                    setNewCategory(null);
                  }
                }}
                placeholder="New category, like Pets"
                aria-label="New category name"
                maxLength={30}
                className="h-11 w-0 min-w-0 flex-1 rounded-full border border-line bg-surface text-ink placeholder:text-ink-3 transition-[border-color,box-shadow] focus:border-accent focus:outline-none focus:ring-4 focus:ring-[var(--focus-ring)] px-3.5 text-[15px]"
              />
              <button
                type="button"
                onClick={addNewCategory}
                disabled={!newCategory.name.trim()}
                className="h-11 shrink-0 rounded-full bg-primary px-4 text-[14px] font-semibold text-on-primary transition-[opacity,transform] duration-150 active:scale-[0.97] disabled:opacity-40"
              >
                Add
              </button>
              <IconButton label="Cancel new category" onClick={() => setNewCategory(null)} className="shrink-0">
                <X className="h-4 w-4" />
              </IconButton>
            </div>
          )}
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
          <TextInput id="entry-date" type="date" value={date} max={canSchedule ? undefined : latest} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label="Note" htmlFor="entry-note">
          <TextInput id="entry-note" value={note} onChange={(e) => changeNote(e.target.value)} placeholder={mode === "income" ? "November salary" : "Lunch with team"} />
          {learned && (
            <p className="animate-fade mt-1.5 flex items-start gap-1.5 text-[12px] leading-snug text-ink-3">
              <Sparkles className="mt-px h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
              <span>
                Filed under <span className="font-semibold text-ink-2">{learned.category}</span>, {learned.same ? "like last time" : <>like “{learned.like}”</>}
              </span>
            </p>
          )}
        </Field>
      </div>
      {later && (
        <div className="animate-fade -mt-1 mb-4 flex items-start gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] leading-snug text-ink-2">
          <CalendarClock className="mt-px h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>
            {repeat ? (
              autoPay ? (
                <>Starts {shortDate(new Date(dateInputToISO(date)))}, then pays itself on each due date.</>
              ) : (
                <>Starts {shortDate(new Date(dateInputToISO(date)))}. Each one waits under Due until you mark it paid.</>
              )
            ) : (
              <>
                Not logged yet. It waits in <span className="font-semibold text-ink">Due {dueWhen(date)}</span> until you tap Mark paid.
              </>
            )}
          </span>
        </div>
      )}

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
        <FormFooter onSave={save} saving={saving} saveLabel={edit ? "Save changes" : later ? "Add to Due" : "Save entry"} onDelete={edit ? remove : undefined} />
      </div>
    </div>
  );
}
