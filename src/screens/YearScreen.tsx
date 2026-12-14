import { useMemo, type ReactNode } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarRange, ChevronLeft, ChevronRight, Ellipsis } from "lucide-react";
import { useAppStore } from "../lib/store";
import { useYearEntries } from "../lib/hooks";
import { startMonth, yearReview, type YearReview } from "../lib/yearMath";
import { hasMoney, type MonthTotals } from "../lib/trendMath";
import { investedIn, netWorthParts } from "../lib/wealth";
import { lookupCategory } from "../lib/categories";
import { txnDate } from "../lib/entries";
import { pct, rupees, shortDate } from "../lib/format";
import { MonthByMonth } from "../components/MonthByMonth";
import { MoneyIn, SummaryCard } from "../components/SummaryCard";
import { EntryRow } from "../components/entries";
import { CategoryIcon } from "../components/CategoryIcon";
import { Card, CardHeader, EmptyState, IconButton, Money, ScreenSkeleton } from "../components/ui";

/** The earliest year the switcher goes back to. */
const FIRST_YEAR = 2020;
/** Categories listed by name in Where it went; the rest are summed. */
const TOP_CATEGORIES = 7;

const monthName = (m: Pick<MonthTotals, "year" | "month">) =>
  new Date(m.year, m.month, 1).toLocaleDateString("en-IN", { month: "long" });

/**
 * The year in review (/year/2026): what came in, was spent, invested and left
 * over the year, January to December side by side, and what stood out.
 * Opened from This month.
 */
export default function YearScreen() {
  const params = useParams();
  const navigate = useNavigate();
  const thisYear = new Date().getFullYear();
  const asked = params.year === undefined ? thisYear : Number(params.year);
  const valid = Number.isInteger(asked) && asked >= FIRST_YEAR && asked <= thisYear;
  const year = valid ? asked : thisYear;
  const loaded = useAppStore((s) => s.loaded);
  const editEntry = useAppStore((s) => s.editEntry);
  const entries = useYearEntries(year);
  const review = useMemo(() => yearReview(entries ?? [], year), [entries, year]);
  const loading = entries === null;

  if (!valid) return <Navigate to="/year" replace />;

  const go = (y: number) => navigate(`/year/${y}`, { replace: true });

  return (
    <div>
      <header className="mb-5 flex items-center gap-1">
        <IconButton label="Back to This month" onClick={() => navigate("/month")}>
          <ArrowLeft className="h-5 w-5" />
        </IconButton>
        <IconButton label="Previous year" onClick={() => go(year - 1)} disabled={year <= FIRST_YEAR}>
          <ChevronLeft className="h-5 w-5" />
        </IconButton>
        <h1 className="figure min-w-[150px] text-center text-[19px] text-ink">{year} in review</h1>
        <IconButton label="Next year" onClick={() => go(year + 1)} disabled={year >= thisYear}>
          <ChevronRight className="h-5 w-5" />
        </IconButton>
      </header>

      {!loaded || loading ? (
        <ScreenSkeleton header={false} />
      ) : review.count === 0 ? (
        <Card className="mx-auto max-w-md">
          <EmptyState
            icon={<CalendarRange className="h-5 w-5" />}
            title={`Nothing logged in ${year}`}
            body="What you log shows up here: the year's totals, month by month, and what stood out."
          />
        </Card>
      ) : (
        <>
          <SummaryCard
            summary={review}
            loading={loading}
            name={review.partial ? `${year} so far` : String(year)}
            footer={periodLine(review)}
          />
          <StoodOut review={review} />
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            {review.months.some(hasMoney) && (
              <MonthByMonth key={year} months={review.months} loading={loading} sub="January to December" startAt={startMonth(review)} />
            )}
            <YearSpending review={review} />
            <MoneyIn summary={review} />
            {review.biggest.length > 0 && (
              <Card>
                <CardHeader title="Biggest payments" sub={`The largest single payments in ${year}`} />
                <div className="-mx-1 flex flex-col">
                  {review.biggest.map((t) => (
                    <EntryRow key={t.id} t={t} onOpen={editEntry} showDate />
                  ))}
                </div>
              </Card>
            )}
            {review.partial && <StandingNow />}
          </div>
        </>
      )}
    </div>
  );
}

/** "140 entries, from 3 Jan to 2 Dec." */
function periodLine(r: YearReview) {
  if (!r.firstDay || !r.lastDay) return undefined;
  const entries = `${r.count} ${r.count === 1 ? "entry" : "entries"}`;
  const from = shortDate(r.firstDay);
  const to = shortDate(r.lastDay);
  return from === to ? `${entries}, on ${from}.` : `${entries}, from ${from} to ${to}.`;
}

/** A few figures that stood out: the average month, the most spent, the most left, the biggest payment. */
function StoodOut({ review }: { review: YearReview }) {
  const tiles: { label: string; value: ReactNode; sub: string }[] = [];
  if (review.averageSpent !== null)
    tiles.push({ label: "Spent a month", value: <Money value={review.averageSpent} tone="inherit" />, sub: "on average" });
  if (review.mostSpent)
    tiles.push({
      label: "Most spent",
      value: monthName(review.mostSpent),
      sub: `${rupees(review.mostSpent.spent)}${review.mostSpent.partial ? " so far" : ""}`,
    });
  if (review.bestMonth)
    tiles.push({ label: "Most left", value: monthName(review.bestMonth), sub: `${rupees(review.bestMonth.left)} left` });
  const big = review.biggest[0];
  if (big)
    tiles.push({
      label: "Biggest payment",
      value: <Money value={big.amount} tone="inherit" />,
      // The date first: on a phone the name is what gets cut short.
      sub: `${shortDate(txnDate(big))} · ${big.note?.trim() || big.category}`,
    });
  if (review.income > 0 && review.invested > 0)
    tiles.push({ label: "Invested", value: `${pct(review.invested, review.income)}%`, sub: "of what came in" });
  if (tiles.length === 0) return null;

  return (
    <Card className="mt-4">
      <CardHeader title="What stood out" />
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        {tiles.map((t) => (
          <div key={t.label} className="min-w-0 rounded-2xl bg-surface-2 px-3.5 py-3">
            <dt className="text-[12px] font-medium text-ink-3">{t.label}</dt>
            <dd className="figure mt-0.5 truncate text-[18px] leading-tight text-ink">{t.value}</dd>
            <dd className="mt-0.5 truncate text-[12px] text-ink-3">{t.sub}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** The year's spending by category, biggest first. */
function YearSpending({ review }: { review: YearReview }) {
  const custom = useAppStore((s) => s.categories);
  const rows = review.spentBy.slice(0, TOP_CATEGORIES);
  const rest = review.spentBy.slice(TOP_CATEGORIES).reduce((s, r) => s + r.amount, 0);
  const max = Math.max(...rows.map((r) => r.amount), rest, 1);
  const bar = (name: string, emoji: string, amount: number, color: string) => (
    <li key={name} className="flex items-center gap-3 py-1.5">
      <CategoryIcon name={name} emoji={emoji} color={color} icon={name === "Everything else" ? Ellipsis : undefined} size="md" />
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate text-ink">{name}</span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="text-[12px] text-ink-3">{pct(amount, review.spent) || "<1"}%</span>
            <Money value={amount} className="font-medium" />
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className="animate-grow-x h-full rounded-full" style={{ width: `${(amount / max) * 100}%`, background: color }} />
        </div>
      </div>
    </li>
  );
  return (
    <Card>
      <CardHeader title="Where it went" sub={review.spent > 0 ? `${rupees(review.spent)} spent in ${review.year}` : undefined} />
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-3">No spending logged.</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {rows.map((r) => {
            const look = lookupCategory("expense", r.name, custom);
            return bar(r.name, look.emoji, r.amount, look.color);
          })}
          {rest > 0 && bar("Everything else", "•", rest, "var(--text-3)")}
        </ul>
      )}
    </Card>
  );
}

/** Net worth and investments as they are today: shown with the year you're in. */
function StandingNow() {
  const accounts = useAppStore((s) => s.accounts);
  const investments = useAppStore((s) => s.investments);
  const loans = useAppStore((s) => s.loans);
  const worth = netWorthParts(accounts, investments, loans);
  const putIn = investments.reduce((s, i) => s + investedIn(i), 0);
  const gain = worth.invested - putIn;
  return (
    <Card>
      <CardHeader title="Where you stand now" sub={`As of ${shortDate(new Date())}`} />
      <dl className="divide-y divide-line text-sm">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-ink-2">Net worth</dt>
          <dd>
            <Money value={worth.total} className="font-semibold" />
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-ink-2">In your accounts</dt>
          <dd>
            <Money value={worth.cash} className="font-medium" />
          </dd>
        </div>
        {investments.length > 0 && (
          <div className="flex items-start justify-between gap-3 py-2.5">
            <dt className="text-ink-2">
              Investments
              {putIn > 0 && Math.abs(gain) >= 1 && (
                <span className="mt-0.5 block text-[12px] text-ink-3">
                  {rupees(Math.abs(gain))} ({Math.abs((gain / putIn) * 100).toFixed(1)}%) {gain > 0 ? "more" : "less"} than the {rupees(putIn)} put in
                </span>
              )}
            </dt>
            <dd>
              <Money value={worth.invested} tone="invest" className="font-medium" />
            </dd>
          </div>
        )}
        {worth.owed > 0 && (
          <div className="flex items-center justify-between gap-3 py-2.5">
            <dt className="text-ink-2">Loans owed</dt>
            <dd>
              <Money value={-worth.owed} sign="−" className="font-medium" />
            </dd>
          </div>
        )}
      </dl>
    </Card>
  );
}
