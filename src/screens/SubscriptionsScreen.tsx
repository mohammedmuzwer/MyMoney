import { useMemo, useState, type ReactNode } from "react";
import { Pause, Plus, Repeat, TrendingDown, TrendingUp } from "lucide-react";
import { useAppStore } from "../lib/store";
import { useMonthEntries, usePastMonthsEntries } from "../lib/hooks";
import { monthlyEquivalent, payableNow } from "../lib/bills";
import { lookupCategory } from "../lib/categories";
import { ordinal, rupees } from "../lib/format";
import { brandOf, perText, quickSubscription, renewalText, subscriptionsView, type SubscriptionRow } from "../lib/subscriptions";
import type { Repeat as RepeatSpend } from "../lib/ask";
import type { UpcomingBill } from "../lib/types";
import { BillForm } from "./settings/BillForm";
import { SubscriptionForm } from "./SubscriptionForm";
import { CategoryIcon } from "../components/CategoryIcon";
import { useMarkPaid } from "../components/MarkPaid";
import { Button, Card, CardHeader, EmptyState, Money, PageHeader, ScreenSkeleton, SkeletonRows } from "../components/ui";
import { cx } from "../components/styles";

/** Months of entries read for when each was paid and for repeats not set up. */
const HISTORY_MONTHS = 6;

type Editing = { bill: UpcomingBill | null; draft?: Partial<UpcomingBill> } | null;

const NEW_SUBSCRIPTION: Partial<UpcomingBill> = { type: "subscription", category: "Subscription", frequency: "monthly" };

/**
 * Subscriptions: what your streaming, apps and plans cost a month and a
 * year, each one's next renewal (soonest first), what changed price, what's
 * paused, and repeat spends in your entries that look like subscriptions but
 * aren't set up. They're recurring payments, so they show under Due too.
 */
export default function SubscriptionsScreen() {
  const loaded = useAppStore((s) => s.loaded);
  const bills = useAppStore((s) => s.bills);
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const current = useMonthEntries(y, m);
  const past = usePastMonthsEntries(y, m, HISTORY_MONTHS);
  const entries = useMemo(() => (current && past && !past.loading ? [...past.txns, ...current] : null), [current, past]);
  const view = useMemo(() => subscriptionsView(bills, entries ?? [], new Date()), [bills, entries]);
  const [editing, setEditing] = useState<Editing>(null);
  const { pay, busyId, error, sheet } = useMarkPaid();

  if (!loaded) return <ScreenSkeleton />;
  const add = () => setEditing({ bill: null, draft: NEW_SUBSCRIPTION });
  const quick = !editing?.bill || quickSubscription(editing.bill);
  const none = view.active.length === 0 && view.paused.length === 0;
  const next = view.active.find((r) => r.next);
  const addButton = (
    <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={add} aria-label="Add subscription">
      Add
    </Button>
  );

  return (
    <div>
      <PageHeader title="Subscriptions">{!none && addButton}</PageHeader>

      {view.active.length > 0 && (
        <section className="hero mb-4 rounded-[26px] p-5 sm:p-7">
          <p className="text-[13px] font-semibold tracking-[0.02em] text-on-hero-2">Every month</p>
          <Money value={view.monthly} animate tone="inherit" className="figure mt-2 block text-[44px] leading-none text-on-hero sm:text-[52px]" />
          <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
            <HeroPart label="A year">
              <Money value={view.yearly} animate tone="inherit" />
            </HeroPart>
            <HeroPart label="Active">
              {view.active.length}
              {view.paused.length > 0 && <span className="text-on-hero-2"> · {view.paused.length} paused</span>}
            </HeroPart>
            {next && (
              <HeroPart label="Next" plain>
                <span className="min-w-0 truncate">{next.bill.name}</span>
                <span className="shrink-0 whitespace-nowrap pl-1.5 text-[13px] font-medium text-on-hero-2">{renewalText(next, now).replace(/^Renews |^Pays itself /, "")}</span>
              </HeroPart>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {none ? (
          <Card>
            <EmptyState
              icon={<Repeat className="h-5 w-5" />}
              title="No subscriptions yet"
              body="Add Netflix, Spotify, your phone plan or cloud storage to see what they cost and when each renews."
              action={
                <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={add}>
                  Add subscription
                </Button>
              }
            />
          </Card>
        ) : (
          view.active.length > 0 && (
            <Card>
              <CardHeader title="Coming up" sub="Soonest first. Tap one to change it." />
              {error && <p className="mb-2 text-[13px] text-danger">{error}</p>}
              <ul className="-mx-1 divide-y divide-line">
                {view.active.map((r) => (
                  <ActiveRow
                    key={r.bill.id}
                    r={r}
                    now={now}
                    paying={busyId === r.bill.id}
                    onOpen={() => setEditing({ bill: r.bill })}
                    onPay={r.next ? () => void pay(r.next!) : undefined}
                  />
                ))}
              </ul>
            </Card>
          )
        )}

        {entries === null ? (
          !none && (
            <Card>
              <SkeletonRows count={2} />
            </Card>
          )
        ) : (
          view.spotted.length > 0 && (
            <Card>
              <CardHeader title="Look like subscriptions" sub="They come round every month in your entries but aren't set up yet." />
              <ul className="-mx-1 divide-y divide-line">
                {view.spotted.map((s) => (
                  <SpottedRow
                    key={`${s.name}-${s.category}`}
                    s={s}
                    onAdd={() =>
                      setEditing({
                        bill: null,
                        draft: { ...NEW_SUBSCRIPTION, name: s.name, amount: s.amount, category: s.category, dueDay: s.day, lastPaidDate: s.lastDate },
                      })
                    }
                  />
                ))}
              </ul>
            </Card>
          )
        )}

        {view.paused.length > 0 && (
          <Card>
            <CardHeader title="Paused" sub="Not renewing. Tap one to start it again." />
            <ul className="-mx-1 divide-y divide-line">
              {view.paused.map((b) => (
                <li key={b.id}>
                  <button type="button" onClick={() => setEditing({ bill: b })} className={rowButton}>
                    <SubMark name={b.name} category={b.category} muted />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-ink-2">{b.name}</span>
                      <span className="flex items-center gap-1 text-[13px] text-ink-3">
                        <Pause className="h-3 w-3 shrink-0" />
                        Saving {rupees(Math.round(monthlyEquivalent(b)))} a month
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <Money value={b.amount} className="block text-[15px] font-semibold text-ink-3" />
                      <span className="block text-[12px] text-ink-3">{perText(b)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {sheet}
      {/* The quick sheet, or the full one for a payment it can't show (linked to Wealth, daily, one-time). */}
      <SubscriptionForm open={!!editing && quick} onClose={() => setEditing(null)} bill={editing?.bill ?? null} draft={editing?.draft} />
      <BillForm open={!!editing && !quick} onClose={() => setEditing(null)} bill={editing?.bill ?? null} draft={editing?.draft} />
    </div>
  );
}

const rowButton =
  "flex w-full min-w-0 items-center gap-3 rounded-2xl px-1 py-3 text-left transition-[background-color,transform] duration-150 hover:bg-surface-2 active:scale-[0.985] active:bg-surface-2";

/** A figure in the hero, or with `plain` a line of text (a name and when). */
function HeroPart({ label, plain, children }: { label: string; plain?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center justify-between gap-3 rounded-2xl bg-hero-2 px-4 py-3 sm:block">
      <p className="shrink-0 text-[12px] font-semibold text-on-hero-2">{label}</p>
      <p
        className={cx(
          "flex min-w-0 items-baseline text-on-hero sm:mt-0.5",
          plain ? "text-[15px] font-semibold sm:mt-1.5" : "figure text-[20px] sm:text-[22px]",
        )}
      >
        {children}
      </p>
    </div>
  );
}

/** A service's mark: its colour and first letter for a well-known one, else its category's. */
function SubMark({ name, category, muted }: { name: string; category: string; muted?: boolean }) {
  const custom = useAppStore((s) => s.categories);
  const brand = brandOf(name);
  if (brand) {
    return (
      <span
        className={cx("flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-[18px] font-bold ring-1 ring-inset ring-line", muted && "opacity-50 grayscale")}
        style={{ background: brand.bg, color: brand.fg }}
        aria-hidden="true"
      >
        {name.trim().charAt(0).toUpperCase()}
      </span>
    );
  }
  const look = lookupCategory("expense", category, custom);
  return <CategoryIcon name={look.name} emoji={look.emoji} color={look.color} size="xl" className={cx(muted && "opacity-50 grayscale")} />;
}

function ActiveRow({ r, now, paying, onOpen, onPay }: { r: SubscriptionRow; now: Date; paying: boolean; onOpen: () => void; onPay?: () => void }) {
  const late = r.days !== null && r.days < 0;
  const soon = r.days !== null && r.days <= 3;
  // Due now and not paying itself: mark it paid here, as under Due.
  const canPay = !!r.next && !!onPay && !r.autoPays && r.days !== null && r.days <= 0 && payableNow(r.next, now);
  const up = r.change ? r.change.to > r.change.from : false;
  return (
    <li className="flex items-center gap-2">
      <button type="button" onClick={onOpen} className={rowButton}>
        <SubMark name={r.bill.name} category={r.bill.category} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-ink">{r.bill.name}</span>
          <span className={cx("block truncate text-[13px]", late ? "font-medium text-warning" : soon ? "text-ink-2" : "text-ink-3")}>
            {renewalText(r, now)}
            {r.bill.accountName ? ` · ${r.bill.accountName}` : ""}
          </span>
          {r.change && (
            <span className={cx("mt-0.5 flex items-center gap-1 text-[12px] font-medium", up ? "text-warning" : "text-income")}>
              {up ? <TrendingUp className="h-3 w-3 shrink-0" /> : <TrendingDown className="h-3 w-3 shrink-0" />}
              {up ? "Up" : "Down"} {rupees(Math.abs(r.change.to - r.change.from))}, was {rupees(r.change.from)}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right">
          <Money value={r.bill.amount} className="block text-[15px] font-semibold" />
          <span className="block text-[12px] text-ink-3">{perText(r.bill)}</span>
        </span>
      </button>
      {canPay && (
        <Button size="sm" onClick={onPay} loading={paying} className="shrink-0">
          Mark paid
        </Button>
      )}
    </li>
  );
}

function SpottedRow({ s, onAdd }: { s: RepeatSpend; onAdd: () => void }) {
  return (
    <li className="flex items-center gap-3 px-1 py-3">
      <SubMark name={s.name} category={s.category} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-ink">{s.name}</span>
        <span className="block truncate text-[13px] text-ink-3">
          {rupees(s.amount)} around the {ordinal(s.day)} · {s.months} months running
        </span>
      </span>
      <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={onAdd} aria-label={`Add ${s.name} as a subscription`} className="shrink-0">
        Add
      </Button>
    </li>
  );
}
