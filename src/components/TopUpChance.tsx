import { chancePercent, SPEED_DAYS, type TopUpOutlook } from "../lib/topUp";
import { exactRupees, monthLabel, rupees, shortDate } from "../lib/format";
import { Money } from "./ui";
import { cx } from "./styles";

/** How likely, in words and colour: amber when a top-up is more likely than not to come, green when it's unlikely. */
const level = (o: TopUpOutlook) => {
  const p = chancePercent(o.chance);
  if (o.room <= 0) return { p, word: "Coming", warn: true };
  if (p >= 80) return { p, word: "Very likely", warn: true };
  if (p >= 60) return { p, word: "Likely", warn: true };
  if (p >= 40) return { p, word: "Could go either way", warn: true };
  if (p >= 20) return { p, word: "Unlikely", warn: false };
  return { p, word: p > 0 ? "Very unlikely" : "Not expected", warn: false };
};

/**
 * "63% chance of a top-up": one line under a wallet's balance.
 */
export function TopUpChanceLine({ o }: { o: TopUpOutlook }) {
  const { p, warn } = level(o);
  return (
    <span className="mt-0.5 block truncate text-[12px] text-ink-3">
      <span className={cx("font-semibold", warn ? "text-warning" : "text-income")}>{p}%</span> chance of a top-up
    </span>
  );
}

/**
 * Will this wallet top up before the month ends? The chance, how much it can
 * still go down by, what a day's spending has to stay under to avoid it, and
 * when it reaches the line at the usual speed.
 */
export function TopUpChance({ o, className }: { o: TopUpOutlook; className?: string }) {
  const { p, word, warn } = level(o);
  const now = new Date();
  const month = monthLabel(now.getFullYear(), now.getMonth()).split(" ")[0];
  const monthEnd = shortDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const line = rupees(o.rule.below);

  return (
    <section className={cx("rounded-2xl border border-line bg-surface px-3.5 py-3", className)} aria-label={`${o.wallet.name} top-up chance`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-ink">{o.wallet.name} top-up</p>
          <p className="text-[12px] leading-snug text-ink-3">
            Chance it tops up in {month}: {rupees(o.rule.amount)} from {o.from.name} when it goes below {line}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <span className="figure block text-[28px] leading-none text-ink">{p}%</span>
          <span
            className={cx(
              "mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold",
              warn ? "bg-warning-bg text-warning" : "bg-income-bg text-income",
            )}
          >
            {word}
          </span>
        </div>
      </div>

      <div
        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-3"
        role="meter"
        aria-label="Chance of a top-up"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={p}
        aria-valuetext={`${p}%, ${word.toLowerCase()}`}
      >
        <div className={cx("h-full rounded-full", warn ? "bg-warning" : "bg-income")} style={{ width: `${Math.max(p, p > 0 ? 3 : 0)}%` }} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl bg-surface-2 px-3 py-2">
          <span className="block text-[12px] text-ink-3">Room above {line}</span>
          <Money value={Math.max(0, o.room)} exact className="figure block text-[17px] leading-tight" />
        </div>
        <div className="rounded-xl bg-surface-2 px-3 py-2">
          <span className="block text-[12px] text-ink-3">Your speed</span>
          <span className="figure block text-[17px] leading-tight text-ink">
            {rupees(Math.round(o.perDay))}
            <span className="font-sans text-[12px] font-medium text-ink-3"> a day</span>
          </span>
        </div>
      </div>

      {o.room <= 0 ? (
        <p className="mt-3 text-[13px] text-ink-2">
          After what's still due from it, it's at {line} or less, so {rupees(o.rule.amount)} comes in from {o.from.name} next.
        </p>
      ) : (
        <>
          <p className="mt-3 text-[13px] text-ink-2">
            To keep it from topping up, spend under <span className="font-semibold text-ink">{exactRupees(o.room)}</span> from it till {monthEnd}: about{" "}
            <span className="font-semibold text-ink">{rupees(o.safePerDay)} a day</span>.
          </p>
          <p className="mt-1 text-[13px] text-ink-2">
            {o.perDay <= 0 ? (
              `Nothing was spent from it in the last ${SPEED_DAYS} days.`
            ) : o.reachesLine ? (
              <>
                At {rupees(Math.round(o.perDay))} a day it reaches {line} around <span className="font-semibold text-ink">{shortDate(o.reachesLine)}</span>.
              </>
            ) : (
              `At ${rupees(Math.round(o.perDay))} a day it lasts past ${monthEnd}.`
            )}
          </p>
        </>
      )}

      <p className="mt-2 text-[12px] leading-snug text-ink-3">
        {o.spent > 0 ? `From ${exactRupees(o.spent)} spent from it in the last ${SPEED_DAYS} days` : `From the last ${SPEED_DAYS} days`}
        {o.addedOn ? ` (you added it on ${shortDate(o.addedOn)}, so this gets surer as you log more)` : ""}. A top-up moves {rupees(o.rule.amount)} from {o.from.name}{" "}
        into it; your total stays the same.
      </p>
    </section>
  );
}
