import { useState } from "react";
import { Plus, RefreshCw, TrendingUp, Landmark, ShieldCheck, Target, Wallet, ChevronRight } from "lucide-react";
import { useAppStore } from "../lib/store";
import {
  INVESTMENT_TYPES,
  cardLimitText,
  daysUntil,
  gainOf,
  investedIn,
  isSip,
  loanRepaidPct,
  netWorthParts,
  setInvestmentValue,
  sipLabel,
} from "../lib/wealth";
import { latestNav } from "../lib/funds";
import { gramsLabel } from "../lib/metals";
import { compactRupees, pct, rupees, shortDate } from "../lib/format";
import type { Account, Goal, Insurance, Investment, Loan } from "../lib/types";
import { AccountForm } from "./settings/AccountForm";
import { AccountSheet } from "../components/AccountSheet";
import { WealthForecast } from "../components/WealthForecast";
import { ACCOUNT_TYPE_LABEL } from "../lib/format";
import { GoalForm, InsuranceForm, InvestmentForm, LoanForm } from "./wealth/forms";
import { CategoryIcon } from "../components/CategoryIcon";
import { lookupCategory } from "../lib/categories";
import { INVESTMENT_CATEGORY } from "../lib/categoryIcons";
import { Button, Card, CardHeader, Chip, EmptyState, IconButton, Money, PageHeader, ProgressBar, ScreenSkeleton } from "../components/ui";
import { cx } from "../components/styles";

type Editing =
  | { kind: "account"; item: Account | null }
  | { kind: "investment"; item: Investment | null }
  | { kind: "loan"; item: Loan | null }
  | { kind: "insurance"; item: Insurance | null }
  | { kind: "goal"; item: Goal | null }
  | null;

export default function WealthScreen() {
  const loaded = useAppStore((s) => s.loaded);
  const accounts = useAppStore((s) => s.accounts);
  const investments = useAppStore((s) => s.investments);
  const loans = useAppStore((s) => s.loans);
  const insurance = useAppStore((s) => s.insurance);
  const goals = useAppStore((s) => s.goals);
  const [editing, setEditing] = useState<Editing>(null);
  const [checking, setChecking] = useState<Account | null>(null);
  const close = () => setEditing(null);

  if (!loaded) return <ScreenSkeleton />;
  const worth = netWorthParts(accounts, investments, loans);

  return (
    <div>
      <PageHeader title="Wealth" />

      <section className="hero mb-4 rounded-[26px] p-5 sm:p-7">
        <p className="text-[13px] font-semibold tracking-[0.02em] text-on-hero-2">Net worth</p>
        <Money value={worth.total} animate tone="inherit" className="figure mt-2 block text-[44px] leading-none text-on-hero sm:text-[52px]" />
        <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
          <Part label="In accounts" value={worth.cash} exact dot="bg-hero-gold" />
          <Part label="Investments" value={worth.invested} dot="bg-hero-invest" />
          <Part label="Loans owed" value={-worth.owed} dot="bg-hero-spent" />
        </div>
      </section>

      <WealthForecast />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AccountsCard
          accounts={accounts}
          onOpen={setChecking}
          onAdd={() => setEditing({ kind: "account", item: null })}
        />
        <InvestmentsCard investments={investments} onEdit={(item) => setEditing({ kind: "investment", item })} />
        <LoansCard loans={loans} onEdit={(item) => setEditing({ kind: "loan", item })} />
        <InsuranceCard policies={insurance} onEdit={(item) => setEditing({ kind: "insurance", item })} />
        <GoalsCard goals={goals} onEdit={(item) => setEditing({ kind: "goal", item })} />
      </div>

      <AccountSheet account={checking} onClose={() => setChecking(null)} onEdit={(item) => setEditing({ kind: "account", item })} />
      <AccountForm open={editing?.kind === "account"} onClose={close} account={editing?.kind === "account" ? editing.item : null} />
      <InvestmentForm open={editing?.kind === "investment"} onClose={close} item={editing?.kind === "investment" ? editing.item : null} />
      <LoanForm open={editing?.kind === "loan"} onClose={close} item={editing?.kind === "loan" ? editing.item : null} />
      <InsuranceForm open={editing?.kind === "insurance"} onClose={close} item={editing?.kind === "insurance" ? editing.item : null} />
      <GoalForm open={editing?.kind === "goal"} onClose={close} item={editing?.kind === "goal" ? editing.item : null} />
    </div>
  );
}

/** One part of net worth, on the hero card. */
function Part({ label, value, exact, dot }: { label: string; value: number; exact?: boolean; dot: string }) {
  return (
    <div className="flex items-center justify-between rounded-2xl bg-hero-2 px-4 py-3 sm:block">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold text-on-hero-2">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        {label}
      </p>
      <Money value={value} exact={exact} animate tone="inherit" className="figure text-[20px] text-on-hero sm:mt-0.5 sm:block sm:text-[22px]" />
    </div>
  );
}

const AddButton = ({ onClick, label }: { onClick: () => void; label: string }) => (
  <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={onClick} aria-label={label}>
    Add
  </Button>
);

function Row({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-surface-2">
        {children}
      </button>
    </li>
  );
}

function AccountsCard({ accounts, onOpen, onAdd }: { accounts: Account[]; onOpen: (a: Account) => void; onAdd: () => void }) {
  return (
    <Card>
      <CardHeader title="Accounts" action={<AddButton label="Add account" onClick={onAdd} />} />
      {accounts.length === 0 ? (
        <EmptyState icon={<Wallet className="h-5 w-5" />} title="No accounts yet" body="Add your bank, UPI and cash." />
      ) : (
        <ul className="divide-y divide-line">
          {accounts.map((a) => (
            <Row key={a.id} onClick={() => onOpen(a)}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: a.color || "var(--text-3)" }} />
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
            </Row>
          ))}
        </ul>
      )}
    </Card>
  );
}

type InvestmentTab = "all" | Investment["type"];
const TAB_KEY = "wealthos.investmentsTab";

/** Holdings of unknown kinds are shown under Other. */
const kindOf = (i: Investment): Investment["type"] =>
  INVESTMENT_TYPES.some((t) => t.value === i.type) ? i.type : "other";

const gainPct = (gain: number, putIn: number) => (putIn > 0 ? (gain / putIn) * 100 : 0);

function InvestmentsCard({ investments, onEdit }: { investments: Investment[]; onEdit: (i: Investment | null) => void }) {
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  // Tabs: All (a short summary per group) or one group's holdings. Remembered on this device.
  const [tab, setTabState] = useState<InvestmentTab>(() => {
    try {
      return (localStorage.getItem(TAB_KEY) as InvestmentTab | null) ?? "all";
    } catch {
      return "all";
    }
  });
  const setTab = (t: InvestmentTab) => {
    setTabState(t);
    try {
      localStorage.setItem(TAB_KEY, t);
    } catch {
      // Storage can be unavailable (private mode); the tab just isn't remembered.
    }
  };

  const groups = INVESTMENT_TYPES.map((type) => {
    const items = investments
      .filter((i) => kindOf(i) === type.value)
      .sort((a, b) => (b.currentValue ?? 0) - (a.currentValue ?? 0));
    const value = items.reduce((s, i) => s + (i.currentValue ?? 0), 0);
    const putIn = items.reduce((s, i) => s + investedIn(i), 0);
    return { type, items, value, putIn, gain: value - putIn };
  }).filter((g) => g.items.length > 0);

  // If the remembered group has no holdings any more, fall back to All.
  const active: InvestmentTab = tab === "all" || groups.some((g) => g.type.value === tab) ? tab : "all";
  const group = groups.find((g) => g.type.value === active);
  const putIn = group ? group.putIn : investments.reduce((s, i) => s + investedIn(i), 0);
  const value = group ? group.value : investments.reduce((s, i) => s + (i.currentValue ?? 0), 0);
  const gain = value - putIn;

  const refresh = async (inv: Investment) => {
    if (!inv.schemeCode) return;
    setRefreshing(inv.id);
    setNote("");
    try {
      const nav = await latestNav(inv.schemeCode);
      if (!nav) setNote("Couldn't get the latest price. Try again later.");
      else if (inv.units && inv.units > 0) {
        await setInvestmentValue(inv.id, inv.units * nav.nav, nav.date);
        setNote(`${inv.name.split(" - ")[0]}: ₹${nav.nav.toFixed(2)} per unit on ${nav.date}. Value updated.`);
      } else {
        setNote(`${inv.name.split(" - ")[0]}: ₹${nav.nav.toFixed(2)} per unit on ${nav.date}. Add units held to update the value automatically.`);
      }
    } catch {
      setNote("Couldn't get the latest price. Try again later.");
    } finally {
      setRefreshing(null);
    }
  };

  return (
    <Card>
      <CardHeader title="Investments" action={<AddButton label="Add investment" onClick={() => onEdit(null)} />} />
      {investments.length === 0 ? (
        <EmptyState icon={<TrendingUp className="h-5 w-5" />} title="No investments yet" body="Add SIPs, mutual funds, stocks, gold or FDs to see them grow." />
      ) : (
        <>
          <div className="no-scrollbar -mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-0.5" aria-label="Investment groups">
            <Chip active={active === "all"} onClick={() => setTab("all")}>
              All <span className="opacity-60">{investments.length}</span>
            </Chip>
            {groups.map((g) => (
              <Chip key={g.type.value} active={active === g.type.value} onClick={() => setTab(g.type.value)}>
                {g.type.label} <span className="opacity-60">{g.items.length}</span>
              </Chip>
            ))}
          </div>

          <div className="mb-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-surface-2 px-2 py-2">
              <p className="text-[12px] text-ink-3">Put in</p>
              <p className="num text-sm font-semibold text-ink">{compactRupees(putIn)}</p>
            </div>
            <div className="rounded-xl bg-surface-2 px-2 py-2">
              <p className="text-[12px] text-ink-3">Value now</p>
              <p className="num text-sm font-semibold text-invest">{compactRupees(value)}</p>
            </div>
            <div className="rounded-xl bg-surface-2 px-2 py-2">
              <p className="text-[12px] text-ink-3">Gain</p>
              <p className={cx("num text-sm font-semibold", gain >= 0 ? "text-income" : "text-expense")}>
                {gain >= 0 ? "+" : "−"}{compactRupees(Math.abs(gain))}
              </p>
            </div>
          </div>
          {note && <p className="mb-2 rounded-xl bg-invest-bg px-3 py-2 text-[13px] text-invest">{note}</p>}

          {group ? (
            <InvestmentRows investments={group.items} onEdit={onEdit} onRefresh={(inv) => void refresh(inv)} refreshing={refreshing} />
          ) : (
            <ul className="divide-y divide-line">
              {groups.map((g) => (
                <li key={g.type.value}>
                  <button
                    type="button"
                    onClick={() => setTab(g.type.value)}
                    className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-surface-2"
                  >
                    <CategoryIcon {...lookupCategory("invest", INVESTMENT_CATEGORY[g.type.value])} size="lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-ink">{g.type.label}</span>
                      <span className="block truncate text-[13px] text-ink-3">
                        {g.items.length} {g.items.length === 1 ? "holding" : "holdings"} · put in {compactRupees(g.putIn)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <Money value={g.value} className="block text-[15px] font-semibold" />
                      <span className={cx("num block text-[12px]", g.gain >= 0 ? "text-income" : "text-expense")}>
                        {g.gain >= 0 ? "+" : "−"}{Math.abs(gainPct(g.gain, g.putIn)).toFixed(1)}%
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

function InvestmentRows({
  investments,
  onEdit,
  onRefresh,
  refreshing,
}: {
  investments: Investment[];
  onEdit: (i: Investment) => void;
  onRefresh: (i: Investment) => void;
  refreshing: string | null;
}) {
  return (
          <ul className="divide-y divide-line">
            {investments.map((inv) => {
              const g = gainOf(inv);
              const type = INVESTMENT_TYPES.find((t) => t.value === inv.type);
              return (
                <li key={inv.id} className="flex items-center gap-1">
                  <button type="button" onClick={() => onEdit(inv)} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-2.5 text-left hover:bg-surface-2">
                    <CategoryIcon {...lookupCategory("invest", INVESTMENT_CATEGORY[type?.value ?? "other"])} size="lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium text-ink">{inv.name}</span>
                      <span className="block truncate text-[13px] text-ink-3">
                        {isSip(inv) ? sipLabel(inv) : type?.label}
                        {inv.grams ? ` · ${gramsLabel(inv.grams)}` : ""}
                        {` · put in ${compactRupees(investedIn(inv))}`}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <Money value={inv.currentValue ?? 0} className="block text-[15px] font-semibold" />
                      {g && (
                        <span className={cx("num block text-[12px]", g.gain >= 0 ? "text-income" : "text-expense")}>
                          {g.gain >= 0 ? "+" : "−"}{Math.abs(g.pct).toFixed(1)}%
                        </span>
                      )}
                    </span>
                  </button>
                  {inv.schemeCode ? (
                    <IconButton label={`Refresh price for ${inv.name}`} onClick={() => onRefresh(inv)} disabled={refreshing === inv.id}>
                      <RefreshCw className={cx("h-4 w-4", refreshing === inv.id && "animate-[spin_0.8s_linear_infinite]")} />
                    </IconButton>
                  ) : null}
                </li>
              );
            })}
          </ul>
  );
}

function LoansCard({ loans, onEdit }: { loans: Loan[]; onEdit: (l: Loan | null) => void }) {
  const owed = loans.reduce((s, l) => s + (l.outstanding ?? 0), 0);
  const emi = loans.reduce((s, l) => s + (l.emiAmount ?? 0), 0);
  return (
    <Card>
      <CardHeader
        title="Loans"
        sub={loans.length ? `${rupees(owed)} owed · ${rupees(emi)} EMI a month` : undefined}
        action={<AddButton label="Add loan" onClick={() => onEdit(null)} />}
      />
      {loans.length === 0 ? (
        <EmptyState icon={<Landmark className="h-5 w-5" />} title="No loans" body="Add a home, vehicle or personal loan to track what's left to repay." />
      ) : (
        <ul className="divide-y divide-line">
          {loans.map((l) => {
            const repaid = loanRepaidPct(l);
            return (
              <Row key={l.id} onClick={() => onEdit(l)}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[15px] font-medium text-ink">{l.name}</span>
                    <Money value={l.outstanding} className="text-[15px] font-semibold" />
                  </span>
                  <span className="mb-1.5 flex justify-between text-[13px] text-ink-3">
                    <span>{[l.lender, l.emiAmount ? `EMI ${rupees(l.emiAmount)}` : null].filter(Boolean).join(" · ")}</span>
                    <span>{Math.round(repaid)}% repaid</span>
                  </span>
                  <ProgressBar value={repaid} tone="income" />
                </span>
              </Row>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function InsuranceCard({ policies, onEdit }: { policies: Insurance[]; onEdit: (i: Insurance | null) => void }) {
  return (
    <Card>
      <CardHeader title="Insurance" action={<AddButton label="Add insurance" onClick={() => onEdit(null)} />} />
      {policies.length === 0 ? (
        <EmptyState icon={<ShieldCheck className="h-5 w-5" />} title="No policies" body="Add health and term cover to keep renewal dates in view." />
      ) : (
        <ul className="divide-y divide-line">
          {policies.map((p) => {
            const days = daysUntil(p.renewalDate);
            return (
              <Row key={p.id} onClick={() => onEdit(p)}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-ink">{p.name}</span>
                  <span className="block truncate text-[13px] text-ink-3">
                    {[
                      p.provider,
                      p.coverAmount ? `${compactRupees(p.coverAmount)} cover` : null,
                      p.premiumEndDate
                        ? `pay till ${new Date(`${p.premiumEndDate}T12:00:00`).toLocaleString("en-IN", { month: "short", year: "numeric" })}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="num block text-sm font-semibold text-ink">
                    {rupees(p.premium)}<span className="font-normal text-ink-3">/{p.premiumFrequency === "monthly" ? "mo" : p.premiumFrequency === "quarterly" ? "qtr" : "yr"}</span>
                  </span>
                  {days !== null && (
                    <span className={cx("block text-[12px]", days < 0 ? "text-danger" : days <= 30 ? "text-warning" : "text-ink-3")}>
                      {days < 0 ? "Renewal passed" : days === 0 ? "Renews today" : `Renews ${shortDate(new Date(p.renewalDate))}`}
                    </span>
                  )}
                </span>
              </Row>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function GoalsCard({ goals, onEdit }: { goals: Goal[]; onEdit: (g: Goal | null) => void }) {
  return (
    <Card>
      <CardHeader title="Goals" action={<AddButton label="Add goal" onClick={() => onEdit(null)} />} />
      {goals.length === 0 ? (
        <EmptyState icon={<Target className="h-5 w-5" />} title="No goals yet" body="An emergency fund, a trip, a down payment. Set a target and track it." />
      ) : (
        <ul className="divide-y divide-line">
          {goals.map((g) => (
            <Row key={g.id} onClick={() => onEdit(g)}>
              <CategoryIcon
                name=""
                emoji={g.emoji && g.emoji !== "🎯" ? g.emoji : undefined}
                icon={g.emoji && g.emoji !== "🎯" ? undefined : Target}
                color="var(--invest)"
                size="lg"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[15px] font-medium text-ink">{g.name}</span>
                  <span className="num shrink-0 text-[13px] text-ink-2">
                    {compactRupees(g.currentAmount)} of {compactRupees(g.targetAmount)}
                  </span>
                </span>
                <span className="mb-1.5 block text-[13px] text-ink-3">
                  {pct(g.currentAmount, g.targetAmount)}%{g.targetDate ? ` · by ${shortDate(new Date(g.targetDate))}` : ""}
                </span>
                <ProgressBar value={pct(g.currentAmount, g.targetAmount)} tone="invest" />
              </span>
            </Row>
          ))}
        </ul>
      )}
    </Card>
  );
}
