import { useState } from "react";
import { CalendarDays, ListChecks, TrendingUp } from "lucide-react";
import { hasPracticeLogin, signInAnon, signInPractice, signInWithGoogle } from "../lib/firebase";
import { Logo } from "../components/AppShell";
import { Button, ErrorNote } from "../components/ui";

const POINTS = [
  { icon: CalendarDays, title: "Your month at a glance", body: "Salary in, spending out, money invested and what's left." },
  { icon: ListChecks, title: "Every rupee in one place", body: "Log entries for any day, from any account, and edit them later." },
  { icon: TrendingUp, title: "Watch your wealth grow", body: "Investments, loans, insurance and goals add up to your net worth." },
];

export default function WelcomeScreen() {
  const [busy, setBusy] = useState<"google" | "guest" | "practice" | null>(null);
  const [error, setError] = useState("");

  const run = async (kind: "google" | "guest" | "practice") => {
    setBusy(kind);
    setError("");
    try {
      await (kind === "google" ? signInWithGoogle() : kind === "practice" ? signInPractice() : signInAnon());
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
        setError("Couldn't sign in. Check your connection and try again.");
      }
      setBusy(null);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <Logo />
        <h1 className="figure mt-10 text-[38px] leading-[1.1] text-ink">Your money, month by month.</h1>
        <p className="mt-2 text-[15px] text-ink-2">Log your salary, what you spend and what you invest. See what's left each month, and how your net worth grows.</p>

        <ul className="mt-8 flex flex-col gap-4">
          {POINTS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent-bg text-accent">
                <Icon className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-[15px] font-semibold text-ink">{title}</span>
                <span className="block text-sm text-ink-2">{body}</span>
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-10 flex flex-col gap-2">
          <ErrorNote>{error}</ErrorNote>
          {hasPracticeLogin && (
            <>
              <Button variant="primary" size="lg" full onClick={() => void run("practice")} loading={busy === "practice"} disabled={!!busy}>
                Open practice data
              </Button>
              <p className="mb-3 text-center text-[13px] text-ink-3">Practice server only: the same data as on your laptop.</p>
            </>
          )}
          {/* On the practice server your data is the practice login, so a new
              Google or guest account would only ever be empty. */}
          {!hasPracticeLogin && (
            <>
              <Button variant="primary" size="lg" full onClick={() => void run("google")} loading={busy === "google"} disabled={!!busy}>
                Continue with Google
              </Button>
              <Button size="lg" full onClick={() => void run("guest")} loading={busy === "guest"} disabled={!!busy}>
                Try it as a guest
              </Button>
              <p className="mt-1 text-center text-[13px] text-ink-3">
                Guest data is saved online but only this browser can reach it. You can link Google later in Settings.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
