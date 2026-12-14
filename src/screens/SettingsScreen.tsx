import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { linkWithPopup } from "firebase/auth";
import { Plus, X, LogOut, CalendarClock, Tag, Briefcase, Monitor, Sun, Moon } from "lucide-react";
import { auth, googleProvider, signOutUser } from "../lib/firebase";
import { useAppStore } from "../lib/store";
import { DEFAULT_CATEGORIES, SWATCHES } from "../lib/categories";
import { categoryInk } from "../lib/categoryIcons";
import { CategoryGlyph } from "../components/CategoryIcon";
import { addCategory, addLabel, countLabelUses, deleteCategory, deleteLabel, updateLabel } from "../lib/labels";
import { ordinal, rupees, shortDate } from "../lib/format";
import { cycleDays, monthlyEquivalent, nextCycleDate, onceDue } from "../lib/bills";
import { useTheme, type ThemeChoice } from "../lib/theme";
import type { Account, CategoryKind, IncomeSource, Label, UpcomingBill } from "../lib/types";
import { AccountForm } from "./settings/AccountForm";
import { ACCOUNT_TYPE_LABEL } from "../lib/format";
import { cardLimitText } from "../lib/wealthMath";
import { BillForm } from "./settings/BillForm";
import { IncomeForm } from "./settings/IncomeForm";
import { BackupSection } from "./settings/BackupSection";
import { QuickAddSection } from "./settings/QuickAddSection";
import { LockSection } from "./settings/LockSection";
import { Button, Card, CardHeader, Chip, ColorPicker, EmptyState, ErrorNote, Field, FormFooter, Money, PageHeader, Segmented, Sheet, TextInput } from "../components/ui";
import { cx } from "../components/styles";

export default function SettingsScreen() {
  const { hash } = useLocation();
  // Deep links such as /settings#recurring scroll to that section.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [hash]);

  return (
    <div>
      <PageHeader title="Settings" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <ProfileCard />
          <AccountsSection />
          <IncomeSection />
          <RecurringSection />
        </div>
        <div className="flex flex-col gap-4">
          <AppearanceSection />
          <LockSection />
          <QuickAddSection />
          <CategoriesSection />
          <LabelsSection />
          <BackupSection />
          <p className="px-1 text-center text-[13px] text-ink-3">My Money · your money, month by month</p>
        </div>
      </div>
    </div>
  );
}

/** Light, dark, or whatever this phone or computer is set to. Saved on this device. */
function AppearanceSection() {
  const { choice, dark, setChoice } = useTheme();
  const options: { value: ThemeChoice; label: React.ReactNode }[] = [
    { value: "system", label: <span className="inline-flex items-center justify-center gap-1.5"><Monitor className="h-4 w-4" aria-hidden="true" />Auto</span> },
    { value: "light", label: <span className="inline-flex items-center justify-center gap-1.5"><Sun className="h-4 w-4" aria-hidden="true" />Light</span> },
    { value: "dark", label: <span className="inline-flex items-center justify-center gap-1.5"><Moon className="h-4 w-4" aria-hidden="true" />Dark</span> },
  ];
  return (
    <Card>
      <CardHeader
        title="Appearance"
        sub={choice === "system" ? `Auto: follows this device, ${dark ? "dark" : "light"} now` : "Saved on this device"}
      />
      <Segmented options={options} value={choice} onChange={setChoice} />
    </Card>
  );
}

function ProfileCard() {
  const user = useAppStore((s) => s.user);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const initial = (user?.name || user?.email || "G").trim().charAt(0).toUpperCase();

  const linkGoogle = async () => {
    const current = auth.currentUser;
    if (!current) return;
    setBusy(true);
    setError("");
    try {
      const res = await linkWithPopup(current, googleProvider);
      useAppStore.getState().setUser({
        uid: res.user.uid,
        name: res.user.displayName,
        email: res.user.email,
        isAnonymous: false,
      });
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(
        code === "auth/credential-already-in-use"
          ? "That Google account already has My Money data. Sign out, then sign in with Google to use it."
          : code === "auth/popup-closed-by-user"
          ? ""
          : "Couldn't link the Google account. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const signOut = () => {
    const warn = user?.isAnonymous
      ? "You're using a guest account. Signing out means you can't get back to this data. Sign out anyway?"
      : "Sign out of My Money?";
    if (window.confirm(warn)) void signOutUser();
  };

  return (
    <Card>
      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-2 text-lg font-semibold text-ink">{initial}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{user?.isAnonymous ? "Guest" : user?.name || "Your account"}</p>
          <p className="truncate text-[13px] text-ink-3">{user?.isAnonymous ? "Not linked to an email" : user?.email}</p>
        </div>
        <Button variant="ghost" size="sm" icon={<LogOut className="h-4 w-4" />} onClick={signOut}>
          Sign out
        </Button>
      </div>
      {user?.isAnonymous && (
        <div className="mt-4 rounded-xl bg-warning-bg px-3 py-3 text-[13px] text-warning">
          <p className="mb-2">Your data is saved online, but only this browser can reach it. Link Google to keep it if you change devices or clear your browser.</p>
          <Button size="sm" onClick={() => void linkGoogle()} loading={busy}>Link Google account</Button>
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
    </Card>
  );
}

function AccountsSection() {
  const accounts = useAppStore((s) => s.accounts);
  const [editing, setEditing] = useState<{ item: Account | null } | null>(null);
  return (
    <Card>
      <CardHeader title="Accounts" action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ item: null })}>Add</Button>} />
      {accounts.length === 0 ? (
        <p className="py-4 text-center text-sm text-ink-3">No accounts yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {accounts.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => setEditing({ item: a })} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-surface-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.color || "var(--text-3)" }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-ink">{a.name}</span>
                  <span className="block truncate text-[13px] text-ink-3">
                    {ACCOUNT_TYPE_LABEL[a.type]}
                    {a.isPrimary && " · Main"}
                    {a.useForSpending && " · Spending"}
                    {cardLimitText(a) && ` · ${cardLimitText(a)}`}
                  </span>
                </span>
                <Money value={a.balance} exact tone={a.balance < 0 ? "expense" : "neutral"} className="text-[15px] font-semibold" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <AccountForm open={!!editing} onClose={() => setEditing(null)} account={editing?.item} />
    </Card>
  );
}

/** Salary and other money that comes in every month, for the Next months forecast. */
function IncomeSection() {
  const incomes = useAppStore((s) => s.incomes);
  const [editing, setEditing] = useState<{ item: IncomeSource | null } | null>(null);
  const sorted = [...incomes].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || b.amount - a.amount);
  const total = incomes.reduce((s, i) => s + i.amount, 0);

  return (
    <Card>
      <div id="income" className="scroll-mt-6" />
      <CardHeader
        title="Regular income"
        sub={incomes.length ? `${rupees(total)} a month` : undefined}
        action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ item: null })}>Add</Button>}
      />
      {incomes.length === 0 ? (
        <EmptyState icon={<Briefcase className="h-5 w-5" />} title="No regular income yet" body="Add your salary to see the months ahead on This month." />
      ) : (
        <ul className="divide-y divide-line">
          {sorted.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => setEditing({ item: i })} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-surface-2">
                <span className="text-lg" aria-hidden="true">💼</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-ink">{i.name}</span>
                  <span className="block truncate text-[13px] text-ink-3">
                    Monthly on the {ordinal(i.creditDay)}
                    {i.accountName ? ` · ${i.accountName}` : ""}
                  </span>
                </span>
                <Money value={i.amount} tone="income" className="text-[15px] font-semibold" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <IncomeForm open={!!editing} onClose={() => setEditing(null)} income={editing?.item ?? null} />
    </Card>
  );
}

/** "Monthly on the 5th", "Every 90 days · next 4 Mar", "Once, on 20 Dec". */
const howOften = (b: UpcomingBill) => {
  if (b.frequency === "once") {
    const due = onceDue(b);
    return due ? `Once, on ${shortDate(due)}${due.getFullYear() !== new Date().getFullYear() ? ` ${due.getFullYear()}` : ""}` : "Once";
  }
  if (b.frequency === "daily") return "Every day";
  if (b.frequency === "days") {
    const next = nextCycleDate(b);
    return `Every ${cycleDays(b)} days${next ? ` · next ${shortDate(next)}` : ""}`;
  }
  return `${b.frequency === "monthly" ? "Monthly" : b.frequency === "quarterly" ? "Quarterly" : "Yearly"} on the ${ordinal(b.dueDay)}`;
};

/** The groups the list switches between: the Type picked in the payment's form (subscriptions go with Bills; they have their own tab too). */
type BillGroup = "bill" | "emi" | "sip" | "insurance";
const BILL_GROUPS: { value: BillGroup; label: string }[] = [
  { value: "bill", label: "Bills" },
  { value: "emi", label: "EMIs" },
  { value: "sip", label: "SIPs" },
  { value: "insurance", label: "Insurance" },
];
const groupOf = (b: UpcomingBill): BillGroup =>
  b.type === "emi" || b.type === "sip" || b.type === "insurance" ? b.type : "bill";
const BILL_TAB_KEY = "mymoney.recurringTab";

function RecurringSection() {
  // A one-time payment leaves the list once it's paid: its entry is the record.
  const all = useAppStore((s) => s.bills);
  const bills = useMemo(() => all.filter((b) => !(b.frequency === "once" && b.lastPaidDate)), [all]);
  const [editing, setEditing] = useState<{ item: UpcomingBill | null } | null>(null);
  // Remembered on this device, like the Investments tabs on Wealth.
  const [tab, setTabState] = useState<BillGroup | "all">(() => {
    try {
      return (localStorage.getItem(BILL_TAB_KEY) as BillGroup | null) ?? "all";
    } catch {
      return "all";
    }
  });
  const setTab = (t: BillGroup | "all") => {
    setTabState(t);
    try {
      localStorage.setItem(BILL_TAB_KEY, t);
    } catch {
      // Storage can be unavailable (private mode); the tab just isn't remembered.
    }
  };

  const groups = BILL_GROUPS.map((g) => ({ ...g, count: bills.filter((b) => groupOf(b) === g.value).length })).filter((g) => g.count > 0);
  // A remembered group that's now empty (or only one group at all) shows everything.
  const active = groups.length > 1 && groups.some((g) => g.value === tab) ? tab : "all";
  const shown = active === "all" ? bills : bills.filter((b) => groupOf(b) === active);
  const sorted = [...shown].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.dueDay - b.dueDay);
  const monthly = shown
    .filter((b) => b.isActive)
    .reduce((s, b) => s + monthlyEquivalent(b), 0);
  const groupLabel = BILL_GROUPS.find((g) => g.value === active)?.label;

  return (
    <Card>
      <div id="recurring" className="scroll-mt-6" />
      <CardHeader
        title="Recurring payments"
        sub={bills.length ? `${groupLabel ? `${groupLabel}: about` : "About"} ${rupees(Math.round(monthly))} a month` : undefined}
        action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ item: null })}>Add</Button>}
      />
      {bills.length === 0 ? (
        <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="Nothing recurring yet" body="Rent, EMIs, SIPs and premiums you add here show up under Due this month." />
      ) : (
        <>
          {groups.length > 1 && (
            <div className="no-scrollbar -mx-1 mb-2 flex gap-2 overflow-x-auto px-1 pb-0.5" aria-label="Recurring payment groups">
              <Chip active={active === "all"} onClick={() => setTab("all")}>
                All <span className="opacity-60">{bills.length}</span>
              </Chip>
              {groups.map((g) => (
                <Chip key={g.value} active={active === g.value} onClick={() => setTab(g.value)}>
                  {g.label} <span className="opacity-60">{g.count}</span>
                </Chip>
              ))}
            </div>
          )}
          <ul className="divide-y divide-line">
            {sorted.map((b) => (
              <li key={b.id}>
                <button type="button" onClick={() => setEditing({ item: b })} className={cx("flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-surface-2", !b.isActive && "opacity-50")}>
                  <span className="text-lg" aria-hidden="true">{b.categoryEmoji || "•"}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-ink">{b.name}</span>
                    <span className="block truncate text-[13px] text-ink-3">
                      {!b.isActive ? "Paused" : howOften(b)}
                      {b.isActive && b.autoPay && b.frequency !== "daily" ? " · pays itself" : ""}
                      {b.accountId && b.accountName ? ` · ${b.accountName}` : ""}
                    </span>
                  </span>
                  <Money value={b.amount} className="text-[15px] font-semibold" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <BillForm open={!!editing} onClose={() => setEditing(null)} bill={editing?.item ?? null} />
    </Card>
  );
}

const KIND_LABELS: { value: CategoryKind; label: string }[] = [
  { value: "expense", label: "Spending" },
  { value: "income", label: "Income" },
  { value: "invest", label: "Investing" },
  { value: "bill", label: "Bills" },
];

function CategoriesSection() {
  const custom = useAppStore((s) => s.categories);
  const [kind, setKind] = useState<CategoryKind>("expense");
  const [adding, setAdding] = useState(false);
  const mine = custom.filter((c) => c.kind === kind);

  const remove = (id: string, name: string) => {
    if (window.confirm(`Remove the category ${name}? Entries already using it keep it.`)) void deleteCategory(id);
  };

  return (
    <Card>
      <CardHeader title="Categories" action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Add</Button>} />
      <div className="mb-3">
        <Segmented options={KIND_LABELS} value={kind} onChange={setKind} size="sm" />
      </div>
      <div className="flex flex-wrap gap-2">
        {DEFAULT_CATEGORIES[kind].map((c) => (
          <span key={c.name} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-surface-2 px-3 text-[13px] text-ink-2">
            <CategoryGlyph name={c.name} emoji={c.emoji} size={14} style={{ color: categoryInk(c.color) }} />
            {c.name}
          </span>
        ))}
        {mine.map((c) => (
          <span key={c.id} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line pl-3 pr-1 text-[13px] text-ink">
            <CategoryGlyph name={c.name} emoji={c.emoji} size={14} style={{ color: categoryInk(c.color) }} />
            {c.name}
            <button type="button" aria-label={`Remove ${c.name}`} onClick={() => remove(c.id, c.name)} className="rounded-full p-1 text-ink-3 hover:bg-surface-2 hover:text-ink">
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
      </div>
      {mine.length === 0 && <p className="mt-3 text-[13px] text-ink-3">Add your own to group things your way, like "Kids" or "Pets".</p>}
      <CategoryForm open={adding} onClose={() => setAdding(false)} kind={kind} />
    </Card>
  );
}

function CategoryForm({ open, onClose, kind }: { open: boolean; onClose: () => void; kind: CategoryKind }) {
  return (
    <Sheet open={open} onClose={onClose} title="Add category">
      {open && <CategoryBody kind={kind} onDone={onClose} />}
    </Sheet>
  );
}

function CategoryBody({ kind: startKind, onDone }: { kind: CategoryKind; onDone: () => void }) {
  const custom = useAppStore((s) => s.categories);
  const [kind, setKind] = useState(startKind);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🏷️");
  const [color, setColor] = useState(SWATCHES[custom.length % SWATCHES.length]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const n = name.trim();
    if (!n) return setError("Name the category.");
    const taken = [...DEFAULT_CATEGORIES[kind], ...custom.filter((c) => c.kind === kind)].some((c) => c.name.toLowerCase() === n.toLowerCase());
    if (taken) return setError("That category already exists.");
    setSaving(true);
    try {
      await addCategory(kind, n, emoji.trim() || "🏷️", color);
      onDone();
    } catch (e) {
      console.error("Add category failed", e);
      setError("Couldn't add it. Try again.");
      setSaving(false);
    }
  };

  return (
    <div>
      <Field label="For">
        <Segmented options={KIND_LABELS} value={kind} onChange={setKind} size="sm" />
      </Field>
      <div className="grid grid-cols-[72px_1fr] gap-x-3">
        <Field label="Icon" htmlFor="cat-emoji">
          <TextInput id="cat-emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={4} className="text-center text-lg" />
        </Field>
        <Field label="Name" htmlFor="cat-name">
          <TextInput id="cat-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Kids" autoFocus />
        </Field>
      </div>
      <Field label="Colour">
        <ColorPicker value={color} onChange={setColor} />
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} saveLabel="Add category" />
    </div>
  );
}

function LabelsSection() {
  const labels = useAppStore((s) => s.labels);
  const [editing, setEditing] = useState<{ item: Label | null } | null>(null);
  return (
    <Card>
      <CardHeader
        title="Labels"
        sub="Tag entries across categories, like a trip or a wedding."
        action={<Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ item: null })}>Add</Button>}
      />
      {labels.length === 0 ? (
        <EmptyState icon={<Tag className="h-5 w-5" />} title="No labels yet" body="You can also create one while adding an entry." />
      ) : (
        <div className="flex flex-wrap gap-2">
          {labels.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setEditing({ item: l })}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line px-3 text-[13px] font-medium text-ink hover:border-line-strong"
            >
              <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
              {l.name}
            </button>
          ))}
        </div>
      )}
      <LabelForm open={!!editing} onClose={() => setEditing(null)} label={editing?.item ?? null} />
    </Card>
  );
}

function LabelForm({ open, onClose, label }: { open: boolean; onClose: () => void; label: Label | null }) {
  return (
    <Sheet open={open} onClose={onClose} title={label ? "Edit label" : "Add label"}>
      {open && <LabelBody label={label} onDone={onClose} />}
    </Sheet>
  );
}

function LabelBody({ label, onDone }: { label: Label | null; onDone: () => void }) {
  const labels = useAppStore((s) => s.labels);
  const [name, setName] = useState(label?.name ?? "");
  const [color, setColor] = useState(label?.color ?? SWATCHES[labels.length % SWATCHES.length]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const n = name.trim();
    if (!n) return setError("Name the label.");
    if (labels.some((l) => l.id !== label?.id && l.name.toLowerCase() === n.toLowerCase())) return setError("A label with that name already exists.");
    setSaving(true);
    try {
      if (label) await updateLabel(label, n, color);
      else await addLabel(n, color);
      onDone();
    } catch (e) {
      console.error("Save label failed", e);
      setError("Couldn't save. Try again.");
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!label) return;
    setSaving(true);
    const uses = await countLabelUses(label.name).catch(() => 0);
    setSaving(false);
    const msg = uses > 0 ? `Remove ${label.name} from ${uses} ${uses === 1 ? "entry" : "entries"} and delete it?` : `Delete the label ${label.name}?`;
    if (!window.confirm(msg)) return;
    setSaving(true);
    try {
      await deleteLabel(label);
      onDone();
    } catch (e) {
      console.error("Delete label failed", e);
      setError("Couldn't delete. Try again.");
      setSaving(false);
    }
  };

  return (
    <div>
      <Field label="Name" htmlFor="label-name" hint={label ? "Renaming updates every entry that uses it." : undefined}>
        <TextInput id="label-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Goa trip" autoFocus />
      </Field>
      <Field label="Colour">
        <ColorPicker value={color} onChange={setColor} />
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={label ? remove : undefined} />
    </div>
  );
}
