/**
 * Indian mutual fund lookup via the free mfapi.in service, which allows
 * direct calls from the browser.
 */

export type FundMatch = { schemeCode: number; schemeName: string };

const ACRONYMS = new Set(["SBI", "UTI", "DSP", "ICICI", "HDFC", "IDFC", "LIC", "ELSS", "ETF", "FOF", "NASDAQ", "IDCW", "PSU", "BSE", "NSE", "US", "AMC", "HSBC", "PGIM", "ITI", "JM", "WOC"]);
const SMALL_WORDS = new Set(["of", "and", "the", "in", "for"]);

/**
 * Official scheme names are often in capitals or carry stray punctuation
 * ("SBI CONTRA FUND", "UTI - Flexi Cap Fund."). Make them read naturally:
 * "SBI Contra Fund", "UTI Flexi Cap Fund".
 */
export const tidyFundName = (raw: string) =>
  raw
    .replace(/\.(\s|$)/g, "$1")
    .replace(/^([A-Z][A-Za-z]+)\s+-\s+/, "$1 ")
    .split(/(\s+|-)/)
    .map((word, i) => {
      if (!/[A-Za-z]/.test(word)) return word;
      const upper = word.toUpperCase();
      if (ACRONYMS.has(upper)) return upper;
      if (word !== upper) return word; // already mixed case
      const lower = word.toLowerCase();
      return i > 0 && SMALL_WORDS.has(lower) ? lower : lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join("")
    .replace(/\s+/g, " ")
    // "… Fund - Direct Plan - Growth Option" → "… Fund Direct Growth", as Groww shows it.
    .replace(/\s*-\s*(Direct|Regular)\s+Plan\s*-\s*Growth(\s+Option)?\s*$/i, (_m, plan: string) => ` ${plan.charAt(0).toUpperCase()}${plan.slice(1).toLowerCase()} Growth`)
    .trim();
export type Nav = { nav: number; date: string };

const API = "https://api.mfapi.in/mf";

export async function searchFunds(q: string): Promise<FundMatch[]> {
  if (q.trim().length < 3) return [];
  const res = await fetch(`${API}/search?q=${encodeURIComponent(q.trim())}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Fund search failed (${res.status})`);
  const data = (await res.json()) as FundMatch[];
  return Array.isArray(data) ? data.slice(0, 10) : [];
}

/** Latest price (NAV) per unit for a scheme. */
export async function latestNav(schemeCode: number): Promise<Nav | null> {
  const res = await fetch(`${API}/${schemeCode}/latest`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { data?: { nav: string; date: string }[] };
  const latest = data.data?.[0];
  if (!latest) return null;
  const nav = Number.parseFloat(latest.nav);
  return Number.isFinite(nav) ? { nav, date: latest.date } : null;
}
