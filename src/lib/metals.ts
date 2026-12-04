import type { Investment } from "./types";
import { investedIn } from "./wealthMath";

/**
 * Gold and silver that follow the live price.
 *
 * You type the grams in your locker and the value your app (PhonePe, etc.)
 * shows. Prices in India run above the world price (import duty, the
 * platform's margin), so from those two numbers the app works out how your
 * app's rate compares with the world price, then moves the value with the
 * world price from then on. SIP money logged after that buys more grams.
 */

export type Metal = "gold" | "silver";

export const isMetal = (inv: Pick<Investment, "type">): inv is Pick<Investment, "type"> & { type: Metal } =>
  inv.type === "gold" || inv.type === "silver";

const GRAMS_PER_OUNCE = 31.1034768;
/**
 * A gram costs about this much more to buy than it's worth when sold: the
 * platform's buy/sell gap (about 3%) plus 3% GST. Only used for SIP money
 * logged since you last typed the grams, so a small error stays small.
 */
export const BUY_MARKUP = 1.06;
/** Your app's rate ÷ the world price that we believe; outside this it's likely a typo. */
const RATIO_MIN = 0.6;
const RATIO_MAX = 1.8;

export type MetalPrice = { perGram: number; at: string };

const SYMBOL: Record<Metal, string> = { gold: "XAU", silver: "XAG" };
const FRESH_MS = 9 * 60_000;
const cache = new Map<Metal, { price: MetalPrice; fetched: number }>();
const asking = new Map<Metal, Promise<MetalPrice | null>>();

/**
 * World price of one gram in rupees, from gold-api.com (free, no sign-up;
 * it's only asked for the price). Kept for a few minutes, and callers asking
 * at the same moment share one request, so the form and the background
 * update always agree. Null when it can't be reached and there's nothing kept.
 */
export function worldPrice(metal: Metal): Promise<MetalPrice | null> {
  const kept = cache.get(metal);
  if (kept && Date.now() - kept.fetched < FRESH_MS) return Promise.resolve(kept.price);
  let request = asking.get(metal);
  if (!request) {
    request = fetchPrice(metal).finally(() => asking.delete(metal));
    asking.set(metal, request);
  }
  return request;
}

async function fetchPrice(metal: Metal): Promise<MetalPrice | null> {
  const kept = cache.get(metal);
  try {
    const res = await fetch(`https://api.gold-api.com/price/${SYMBOL[metal]}/INR`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return kept?.price ?? null;
    const data = (await res.json()) as { price?: unknown; updatedAt?: unknown };
    const perOunce = Number(data.price);
    if (!Number.isFinite(perOunce) || perOunce <= 0) return kept?.price ?? null;
    const price = { perGram: perOunce / GRAMS_PER_OUNCE, at: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString() };
    cache.set(metal, { price, fetched: Date.now() });
    return price;
  } catch {
    return kept?.price ?? null;
  }
}

/**
 * Your app's rate over the world price, from the grams and the value it
 * shows. Null when they don't add up to a believable price.
 */
export function rateRatio(value: number, grams: number, worldPerGram: number): number | null {
  if (!(value > 0 && grams > 0 && worldPerGram > 0)) return null;
  const ratio = value / grams / worldPerGram;
  return ratio >= RATIO_MIN && ratio <= RATIO_MAX ? ratio : null;
}

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

export type LiveMetal = { grams: number; gramsPutIn: number; priceRatio: number; rate: number; value: number };

/**
 * A gold or silver holding at the price now: money put in since the grams
 * were last counted buys more grams at today's rate (plus the buy markup),
 * and the value is grams × your app's rate. Null when it can't follow the
 * price: not gold or silver, no grams, or grams and value that don't fit.
 */
export function liveMetal(inv: Investment, worldPerGram: number, now = new Date()): LiveMetal | null {
  const grams0 = inv.grams ?? 0;
  if (!isMetal(inv) || !(grams0 > 0) || !(worldPerGram > 0)) return null;
  const priceRatio = inv.priceRatio && inv.priceRatio > 0 ? inv.priceRatio : rateRatio(inv.currentValue ?? 0, grams0, worldPerGram);
  if (!priceRatio) return null;
  const rate = worldPerGram * priceRatio;
  const putIn = round(investedIn(inv, now), 2);
  const extra = putIn - (inv.gramsPutIn ?? putIn);
  const grams = round(Math.max(0, grams0 + extra / (rate * BUY_MARKUP)), 6);
  return { grams, gramsPutIn: putIn, priceRatio, rate, value: round(grams * rate, 2) };
}

/** Whether the saved holding needs updating to match `live`. */
export const metalChanged = (inv: Investment, live: LiveMetal) =>
  Math.abs(live.value - (inv.currentValue ?? 0)) >= 0.01 ||
  live.grams !== inv.grams ||
  Math.abs(live.gramsPutIn - (inv.gramsPutIn ?? NaN)) >= 0.005 ||
  live.priceRatio !== inv.priceRatio;

/** "0.3886 g", "12.35 g". */
export const gramsLabel = (g: number) =>
  `${g < 1 ? Number(g.toFixed(4)) : Number(g.toFixed(2))} g`;
