import { useEffect, useId, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes } from "react";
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

/** A soft placeholder block while data loads (see .skeleton in index.css). */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton rounded-lg", className)} aria-hidden="true" />;
}

/** Placeholder rows shaped like entries, while a list loads. */
export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-1 py-3">
          <Skeleton className="h-11 w-11 shrink-0 rounded-2xl" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-3.5" />
            <Skeleton className="mt-2 h-3 w-2/5" />
          </div>
          <Skeleton className="h-4 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/** Placeholder bars, while a breakdown like Where it went loads. */
export function SkeletonBars({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-4 py-1">
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <div className="flex justify-between gap-3">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-3.5 w-16" />
          </div>
          <Skeleton className="mt-2 h-1.5 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** A screen's shape while it loads: a big card, tiles, then cards. */
export function ScreenSkeleton({ header = true }: { header?: boolean }) {
  return (
    <div role="status" aria-label="Loading">
      {header && <Skeleton className="mb-5 h-10 w-52 rounded-full" />}
      <Skeleton className="h-[248px] w-full rounded-[26px]" />
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[86px] rounded-card" />
        ))}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-card border border-line bg-surface p-[18px] shadow-card sm:p-6">
            <Skeleton className="h-4 w-32" />
            <SkeletonBars count={3} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProgressBar({ value, tone = "ink" }: { value: number; tone?: "ink" | "income" | "invest" | "expense" }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <div
        className={cx(
          "animate-grow-x h-full rounded-full transition-[width] duration-500 ease-out",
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

const reduceMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * A number easing to `target`: up from 0 when it first shows, then from
 * where it was to each new value. Straight to it with Reduce Motion on.
 */
function useCountUp(target: number, duration = 750) {
  const [shown, setShown] = useState(() => (reduceMotion() || !Number.isFinite(target) ? target : 0));
  const at = useRef(shown);
  useEffect(() => {
    const from = at.current;
    if (from === target) return;
    const length = reduceMotion() || !Number.isFinite(target) ? 0 : duration;
    let frame = 0;
    let start = 0;
    const step = (now: number) => {
      if (!start) start = now;
      const t = length ? Math.min(1, (now - start) / length) : 1;
      const v = t >= 1 ? target : from + (target - from) * (1 - (1 - t) ** 3);
      at.current = v;
      setShown(v);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return shown;
}

type MoneyProps = {
  value: number;
  sign?: "+" | "−" | "auto";
  tone?: Tone;
  exact?: boolean;
  className?: string;
  /** Count up to the amount when it shows or changes: for the big figures. */
  animate?: boolean;
};

const moneyPrefix = (value: number, sign: MoneyProps["sign"]) => (sign === "auto" || sign === undefined ? (value < 0 ? "−" : "") : sign);

/** An amount in rupees. `sign` adds + / −; `exact` keeps the paise on big amounts. */
export function Money({ value, sign, tone = "neutral", exact, className, animate }: MoneyProps) {
  if (animate) return <CountingMoney value={value} sign={sign} exact={exact} className={cx("num", toneClass(tone), className)} />;
  return <span className={cx("num", toneClass(tone), className)}>{moneyPrefix(value, sign)}{exact ? exactRupees(value) : rupees(value)}</span>;
}

function CountingMoney({ value, sign, exact, className }: Pick<MoneyProps, "value" | "sign" | "exact" | "className">) {
  const v = useCountUp(value);
  // Whole rupees on the way; the paise (when asked for) once it lands.
  const shown = v === value ? value : Math.round(v);
  return (
    <span className={className}>
      {moneyPrefix(shown, sign)}
      {exact && v === value ? exactRupees(value) : rupees(shown)}
    </span>
  );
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

/** How long a panel takes to slide away before it's gone. */
const SHEET_OUT_MS = 260;
/** Dragged down this far, or flicked down, a panel closes. */
const DRAG_CLOSE_PX = 110;

/** Before a pull down counts as one: past this, it's a pull, not a tap. */
const PULL_START_PX = 4;

/** Inside something between `el` and `stop` that scrolls sideways (a row of accounts): its swipes are its own. */
const inSideScroller = (el: Element | null, stop: Element) => {
  for (let n = el; n && n !== stop; n = n.parentElement) {
    if (n.scrollWidth <= n.clientWidth + 1) continue;
    const x = getComputedStyle(n).overflowX;
    if (x === "auto" || x === "scroll") return true;
  }
  return false;
};

type SheetContent = { title: ReactNode; children: ReactNode; footer?: ReactNode };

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
  // What's shown, kept while the panel slides away: callers often clear what's
  // inside as they close it ({editing && <Form />}).
  const [shown, setShown] = useState<SheetContent | null>(null);
  // Closed by dragging it down: it carries on down from where it was let go.
  const [flung, setFlung] = useState(false);
  // How far it's being dragged down, while it is.
  const [dragY, setDragY] = useState<number | null>(null);
  if (open && (shown === null || shown.title !== title || shown.children !== children || shown.footer !== footer)) {
    setShown({ title, children, footer });
    if (flung) setFlung(false);
  }
  const closing = !open && shown !== null;
  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(
      () => {
        setShown(null);
        setFlung(false);
      },
      reduceMotion() ? 0 : SHEET_OUT_MS,
    );
    return () => clearTimeout(t);
  }, [closing]);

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

  // Drag down by the top bar to close, on phones (and see the pull on the body below).
  const drag = useRef<{ id: number; y0: number; y: number; t: number; v: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!open || e.button !== 0 || !window.matchMedia("(max-width: 639.98px)").matches) return;
    if ((e.target as HTMLElement).closest("button, a, input, select, textarea")) return;
    drag.current = { id: e.pointerId, y0: e.clientY, y: e.clientY, t: e.timeStamp, v: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dt = Math.max(1, e.timeStamp - d.t);
    d.v = 0.6 * ((e.clientY - d.y) / dt) + 0.4 * d.v;
    d.y = e.clientY;
    d.t = e.timeStamp;
    setDragY(Math.max(0, e.clientY - d.y0));
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    const dy = Math.max(0, d.y - d.y0);
    setDragY(null);
    if (e.type === "pointerup" && (dy > DRAG_CLOSE_PX || (dy > 40 && d.v > 0.5))) {
      setFlung(true);
      close.current();
    }
  };

  // On phones, pulling down anywhere on it, once it's scrolled to the top,
  // drags it down too (and far or fast enough, closes it), like iPhone sheets.
  // Touch events, not pointer ones: the pull has to be able to stop the scroll.
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current;
    if (!open || !el || !window.matchMedia("(max-width: 639.98px)").matches) return;
    let pull: { x0: number; y0: number; y: number; t: number; v: number; on: boolean } | null = null;
    const start = (e: TouchEvent) => {
      const target = e.target as Element;
      const t = e.touches[0];
      pull =
        e.touches.length === 1 && el.scrollTop <= 0 && !target.closest?.('[role="slider"], [data-no-swipe]') && !inSideScroller(target, el)
          ? { x0: t.clientX, y0: t.clientY, y: t.clientY, t: e.timeStamp, v: 0, on: false }
          : null;
    };
    const move = (e: TouchEvent) => {
      if (!pull) return;
      const t = e.touches[0];
      const dx = t.clientX - pull.x0;
      const dy = t.clientY - pull.y0;
      if (!pull.on) {
        if (Math.abs(dx) < PULL_START_PX && Math.abs(dy) < PULL_START_PX) return;
        // Up or sideways, or it has scrolled since: an ordinary scroll.
        if (dy <= 0 || Math.abs(dx) > dy || el.scrollTop > 0) {
          pull = null;
          return;
        }
        pull.on = true;
      }
      if (e.cancelable) e.preventDefault();
      const dt = Math.max(1, e.timeStamp - pull.t);
      pull.v = 0.6 * ((t.clientY - pull.y) / dt) + 0.4 * pull.v;
      pull.y = t.clientY;
      pull.t = e.timeStamp;
      setDragY(Math.max(0, dy - PULL_START_PX));
    };
    const end = (e: TouchEvent) => {
      const p = pull;
      pull = null;
      if (!p?.on) return;
      const dy = Math.max(0, p.y - p.y0 - PULL_START_PX);
      setDragY(null);
      if (e.type === "touchend" && (dy > DRAG_CLOSE_PX || (dy > 40 && p.v > 0.5))) {
        setFlung(true);
        close.current();
      }
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [open]);

  if (!shown) return null;
  const dragging = dragY !== null;
  return (
    <div
      className={cx("fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6", closing && "pointer-events-none")}
      role="dialog"
      aria-modal="true"
      aria-hidden={closing || undefined}
    >
      <div
        className={cx("absolute inset-0 touch-none bg-[var(--overlay)] backdrop-blur-[3px]", closing ? "animate-fade-out" : "animate-fade")}
        style={dragging ? { opacity: Math.max(0.25, 1 - dragY / 500) } : undefined}
        onClick={onClose}
      />
      {/* Moves with a drag; the panel inside does the sliding in and out. */}
      <div
        className={cx("relative flex w-full justify-center", wide ? "sm:max-w-2xl" : "sm:max-w-lg")}
        style={{
          transform: flung ? "translateY(100%)" : dragging ? `translateY(${dragY}px)` : undefined,
          transition: dragging ? "none" : flung ? `transform ${SHEET_OUT_MS - 20}ms cubic-bezier(0.4, 0, 1, 1)` : "transform 380ms var(--ease-sheet)",
        }}
      >
        <div
          className={cx(
            "relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-[28px] border border-b-0 border-line bg-surface shadow-sheet sm:max-h-[86vh] sm:rounded-[28px] sm:border-b sm:shadow-dialog",
            closing ? !flung && "animate-sheet-out" : "animate-sheet",
          )}
        >
          <div
            className="touch-none select-none sm:touch-auto sm:select-auto"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
          >
            <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-surface-3 sm:hidden" />
            <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-3 sm:px-6 sm:pt-6">
              <h2 className="figure min-w-0 truncate text-[22px] leading-tight text-ink">{shown.title}</h2>
              <IconButton label="Close" onClick={onClose}>
                <X className="h-5 w-5" />
              </IconButton>
            </div>
          </div>
          {/* Scrolls up and down only, and never drags the page behind with it. */}
          <div ref={body} className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-5 pb-5 sm:px-6 sm:pb-6">
            {shown.children}
          </div>
          {shown.footer && <div className="pb-safe border-t border-line px-5 py-3 sm:px-6">{shown.footer}</div>}
        </div>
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
/**
 * Accounts side by side in one row: the picked one opens out with its
 * balance, the rest stay small. With many accounts the row scrolls sideways.
 */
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
  const row = useRef<HTMLDivElement>(null);
  // Keep the picked one in view when the row scrolls.
  useEffect(() => {
    const el = row.current;
    const picked = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!el || !picked || el.scrollWidth <= el.clientWidth) return;
    const left = picked.offsetLeft - el.offsetLeft;
    if (left < el.scrollLeft || left + picked.offsetWidth > el.scrollLeft + el.clientWidth)
      el.scrollTo({ left: Math.max(0, left - 8), behavior: reduceMotion() ? "auto" : "smooth" });
  }, [value]);
  if (list.length === 0) {
    return <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-ink-2">Add an account in Settings first.</p>;
  }
  return (
    <div ref={row} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {list.map((a) => {
        const on = a.id === value;
        const left = cardLimitLeft(a);
        const balance = left !== null ? `${exactRupees(left)} left` : `${a.balance < 0 ? "−" : ""}${exactRupees(a.balance)}`;
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => onChange(a.id)}
            aria-pressed={on}
            aria-label={`${a.name}, ${balance}`}
            className={cx(
              "flex h-[60px] min-w-0 items-center rounded-2xl border transition-[flex-grow,background-color,border-color,transform] duration-300 ease-out active:scale-[0.97]",
              on
                ? "min-w-[128px] grow-[2.6] basis-0 gap-2 border-accent bg-accent-bg px-3 text-left"
                : "min-w-[58px] grow basis-0 flex-col justify-center gap-1 border-line bg-surface px-1 text-center hover:border-line-strong",
            )}
          >
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: a.color || "var(--text-3)" }} />
            {on ? (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold text-ink">{a.name}</span>
                <span className={cx("num block truncate text-[12px]", left === null && a.balance < 0 ? "text-expense" : "text-ink-2")}>{balance}</span>
              </span>
            ) : (
              <span className="line-clamp-2 w-full break-words text-[11px] font-medium leading-[1.2] text-ink-2">{a.name}</span>
            )}
          </button>
        );
      })}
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
