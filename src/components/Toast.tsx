import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useAppStore } from "../lib/store";
import { cx } from "./styles";

/** How long "Saved" stays up. */
const SHOW_MS = 1800;
const OUT_MS = 220;

/** A short note after saving ("Saved", "Marked paid"), above the tab bar for a moment. */
export function Toast() {
  const toast = useAppStore((s) => s.toast);
  const hideToast = useAppStore((s) => s.hideToast);
  const [leaving, setLeaving] = useState<number | null>(null);

  useEffect(() => {
    if (!toast) return;
    const out = window.setTimeout(() => setLeaving(toast.id), SHOW_MS);
    const gone = window.setTimeout(() => hideToast(toast.id), SHOW_MS + OUT_MS);
    return () => {
      window.clearTimeout(out);
      window.clearTimeout(gone);
    };
  }, [toast, hideToast]);

  if (!toast) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(92px+env(safe-area-inset-bottom))] z-[60] flex justify-center px-4 lg:bottom-8 lg:pl-64"
      role="status"
      aria-live="polite"
    >
      <div
        key={toast.id}
        className={cx(
          "flex items-center gap-2 rounded-full bg-ink py-2.5 pl-2.5 pr-4 text-[14px] font-semibold text-surface shadow-dialog",
          leaving === toast.id ? "animate-toast-out" : "animate-toast",
        )}
      >
        <span className="animate-pop flex h-6 w-6 items-center justify-center rounded-full bg-accent text-on-primary">
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        </span>
        {toast.text}
      </div>
    </div>
  );
}
