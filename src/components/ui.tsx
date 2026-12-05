import { useEffect, useId, useRef, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";
import { X, Loader2 } from "lucide-react";
import { exactRupees, rupees } from "../lib/format";
import type { Account } from "../lib/types";
import { SWATCHES } from "../lib/categories";
import { cardLimitLeft } from "../lib/wealthMath";
import { cx, inputClass, toneClass, type Tone } from "./styles";

// ─── Buttons ──────────────────────────────────────

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
  full?: boolean;
  loading?: boolean;
};

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  full,
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      className={cx(
        "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold tracking-[-0.005em] transition-[background-color,color,border-color,transform] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 select-none",
        size === "sm" && "h-9 px-3.5 text-[13px]",
        size === "md" && "h-11 px-5 text-sm",
        size === "lg" && "h-[52px] px-6 text-[15px]",
        variant === "primary" && "bg-primary text-on-primary shadow-card hover:bg-primary-hover",
        variant === "secondary" && "border border-line bg-surface text-ink hover:border-line-strong hover:bg-surface-2",
        variant === "ghost" && "text-ink-2 hover:bg-surface-2 hover:text-ink",
        variant === "danger" && "text-danger hover:bg-danger-bg",
        full && "w-full",
        className,
      )}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-[spin_0.8s_linear_infinite]" /> : icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        "inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-2 transition-[background-color,color,transform] duration-150 hover:bg-surface-2 hover:text-ink active:scale-95 disabled:opacity-35 disabled:active:scale-100",
        className,
      )}
    >
      {children}
    </button>
  );
}

// ─── Layout ───────────────────────────────────────

export function Card({
  className,
  children,
  padded = true,
}: {
  className?: string;
  children: ReactNode;
  padded?: boolean;
}) {
  return (
    <section className={cx("rounded-card border border-line bg-surface shadow-card", padded && "p-[18px] sm:p-6", className)}>
      {children}
    </section>
  );
}

export function CardHeader({ title, action, sub }: { title: ReactNode; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        {sub && <p className="mt-0.5 text-[13px] text-ink-3">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function PageHeader({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="figure text-[30px] leading-tight text-ink">{title}</h1>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-4 py-8 text-center">
      {icon && <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-bg text-accent">{icon}</div>}
      <p className="text-[16px] font-semibold text-ink">{title}</p>
      {body && <p className="mt-1 max-w-xs text-sm text-ink-2">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-ink-3" role="status">
      <Loader2 className="h-4 w-4 animate-[spin_0.8s_linear_infinite]" />
      {label}…
    </div>
  );
}

export function ProgressBar({ value, tone = "ink" }: { value: number; tone?: "ink" | "income" | "invest" | "expense" }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <div
        className={cx(
          "h-full rounded-full transition-all",
          tone === "ink" && "bg-accent",
          tone === "income" && "bg-income",
          tone === "invest" && "bg-invest",
          tone === "expense" && "bg-expense",
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

// ─── Money ────────────────────────────────────────

/** An amount in rupees. `sign` adds + / −; `exact` keeps the paise on big amounts. */
export function Money({
  value,
  sign,
  tone = "neutral",
  exact,
  className,
}: {
  value: number;
  sign?: "+" | "−" | "auto";
  tone?: Tone;
  exact?: boolean;
  className?: string;
}) {
  const prefix = sign === "auto" ? (value < 0 ? "−" : "") : sign ?? (value < 0 ? "−" : "");
  return <span className={cx("num", toneClass(tone), className)}>{prefix}{exact ? exactRupees(value) : rupees(value)}</span>;
}

// ─── Sheet (bottom panel on phones, dialog on larger screens) ─────

/**
 * Stop the page behind from scrolling while sheets are open; returns the
 * unlock. Counted, so with one sheet over another (an account, then its edit
 * form) the page unlocks only when the last one closes. (Each sheet putting
 * back what it found could leave the page locked with nothing open.)
 */
let openSheets = 0;
function lockPageScroll() {
  if (openSheets++ === 0) document.body.style.overflow = "hidden";
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--openSheets === 0) document.body.style.overflow = "";
  };
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  // The page behind stays still while any sheet is open (see lockPageScroll).
  useEffect(() => (open ? lockPageScroll() : undefined), [open]);
  // Escape closes it. Kept apart from the lock, so a new onClose each render doesn't touch it.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <div className="animate-fade absolute inset-0 touch-none bg-[var(--overlay)] backdrop-blur-[3px]" onClick={onClose} />
      <div
        className={cx(
          "animate-sheet relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[28px] border border-b-0 border-line bg-surface shadow-sheet sm:max-h-[86vh] sm:rounded-[28px] sm:border-b sm:shadow-dialog",
          wide ? "sm:max-w-2xl" : "sm:max-w-lg",
        )}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-surface-3 sm:hidden" />
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-3 sm:px-6 sm:pt-6">
          <h2 className="figure min-w-0 truncate text-[22px] leading-tight text-ink">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X className="h-5 w-5" />
          </IconButton>
        </div>
        {/* Scrolls up and down only, and never drags the page behind with it. */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-5 sm:px-6 sm:pb-6">{children}</div>
        {footer && <div className="pb-safe border-t border-line px-5 py-3 sm:px-6">{footer}</div>}
      </div>
    </div>
  );
}

// ─── Form fields ──────────────────────────────────

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="mb-4">
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-semibold text-ink-2">
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-[13px] text-danger">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-[13px] text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(inputClass, className)} />;
}

/** Rupee amount input with the numeric keyboard on phones. */
export function MoneyInput({
  value,
  onChange,
  big,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onChange: (v: string) => void;
  big?: boolean;
}) {
  return (
    <div className="relative">
      <span className={cx("pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-3", big ? "figure left-4 text-[26px]" : "left-3.5 text-[15px]")}>₹</span>
      <input
        {...rest}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.,]/g, ""))}
        className={cx(inputClass, "num", big ? "figure h-[68px] pl-10 text-[32px]" : "pl-8")}
      />
    </div>
  );
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx(inputClass, "appearance-none bg-[length:16px] bg-[right_12px_center] bg-no-repeat pr-9", className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238b93a1' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}>
      {children}
    </select>
  );
}

/** A row of mutually exclusive choices. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = "md",
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
}) {
  return (
    <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-full bg-surface-2 p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            "flex-1 whitespace-nowrap rounded-full font-semibold transition-[background-color,color,box-shadow] duration-150",
            size === "sm" ? "px-3 py-1.5 text-[13px]" : "px-3.5 py-2 text-sm",
            o.value === value ? "bg-surface text-ink shadow-card ring-1 ring-line" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({
  active,
  onClick,
  children,
  color,
}: {
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
  color?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold transition-colors",
        active ? "border-primary bg-primary text-on-primary" : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
      )}
    >
      {color && <span className="h-2 w-2 rounded-full" style={{ background: color }} />}
      {children}
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-medium text-ink">{label}</span>
        {hint && <span className="block text-[13px] text-ink-3">{hint}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx("relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200", checked ? "bg-primary" : "bg-surface-3")}
      >
        <span
          className={cx(
            "absolute top-0.5 h-6 w-6 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-all duration-200",
            checked ? "left-[22px]" : "left-0.5",
          )}
        />
      </button>
    </div>
  );
}

/** Pick one account. */
export function AccountPicker({
  accounts,
  value,
  onChange,
  exclude,
}: {
  accounts: Account[];
  value: string;
  onChange: (id: string) => void;
  exclude?: string;
}) {
  const list = accounts.filter((a) => a.id !== exclude);
  if (list.length === 0) {
    return <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-ink-2">Add an account in Settings first.</p>;
  }
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {list.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => onChange(a.id)}
          aria-pressed={a.id === value}
          className={cx(
            "flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-left transition-colors",
            a.id === value ? "border-accent bg-accent-bg" : "border-line bg-surface hover:border-line-strong",
          )}
        >
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: a.color || "var(--text-3)" }} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-ink">{a.name}</span>
            {cardLimitLeft(a) !== null ? (
              // A card shows what can still be spent on it.
              <span className="num block truncate text-[12px] text-ink-3">{exactRupees(cardLimitLeft(a) ?? 0)} left to spend</span>
            ) : (
              <span className={cx("num block text-[12px]", a.balance < 0 ? "text-expense" : "text-ink-3")}>{a.balance < 0 ? "−" : ""}{exactRupees(a.balance)}</span>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Colour ${c}`}
          aria-pressed={c === value}
          onClick={() => onChange(c)}
          className={cx("h-8 w-8 rounded-full border-2 transition-transform", c === value ? "scale-110 border-ink" : "border-transparent")}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

/** Save / Delete row for the bottom of a form sheet. */
export function FormFooter({
  onSave,
  saving,
  saveLabel = "Save",
  onDelete,
}: {
  onSave: () => void;
  saving?: boolean;
  saveLabel?: string;
  onDelete?: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      {onDelete && (
        <Button variant="danger" onClick={onDelete} disabled={saving}>
          Delete
        </Button>
      )}
      <Button variant="primary" className="ml-auto min-w-[120px]" onClick={onSave} loading={saving}>
        {saveLabel}
      </Button>
    </div>
  );
}

export function ErrorNote({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <p className="mb-3 rounded-2xl bg-danger-bg px-3.5 py-2.5 text-[13px] text-danger" role="alert">{children}</p>;
}
