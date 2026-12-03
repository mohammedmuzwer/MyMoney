/** Join class names, skipping empty ones. */
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

/** "inherit" takes the colour of what it sits on, e.g. the hero card. */
export type Tone = "income" | "expense" | "invest" | "neutral" | "muted" | "inherit";

export const toneClass = (tone: Tone) =>
  tone === "income"
    ? "text-income"
    : tone === "expense"
    ? "text-expense"
    : tone === "invest"
    ? "text-invest"
    : tone === "muted"
    ? "text-ink-3"
    : tone === "inherit"
    ? ""
    : "text-ink";

export const inputClass =
  "h-12 w-full rounded-2xl border border-line bg-surface px-3.5 text-[15px] text-ink placeholder:text-ink-3 transition-[border-color,box-shadow] hover:border-line-strong focus:border-accent focus:outline-none focus:ring-4 focus:ring-[var(--focus-ring)]";
