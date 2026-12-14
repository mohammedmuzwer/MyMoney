import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowUp,
  CalendarClock,
  Copy,
  Flag,
  Gauge,
  Lightbulb,
  Lock,
  Mic,
  PiggyBank,
  Receipt,
  Repeat,
  RotateCcw,
  Sparkles,
  Square,
  Target,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { canListen, listen, listensOnDevice, localVoice, onVoices, speak, spokenAnswer, stopSpeaking, voiceTrouble, wakeSpeech, type Listening } from "../lib/voice";
import { useAppStore } from "../lib/store";
import {
  answerQuestion,
  monthRecap,
  normalize,
  parseQuestion,
  rangeFor,
  SUGGESTIONS,
  type Answer,
  type AnswerRow,
  type Chart,
  type Question,
  type RecapPoint,
} from "../lib/ask";
import { readEntriesBetween } from "../lib/transactions";
import { useMonthEntries, usePastMonthsEntries } from "../lib/hooks";
import { niceTop } from "../lib/trendMath";
import { compactRupees, monthLabel, rupees } from "../lib/format";
import type { Transaction } from "../lib/types";
import { EntryRow } from "./entries";
import { Chip, Money, Sheet, SkeletonRows, TextInput } from "./ui";
import { cx } from "./styles";

/** This month's header button that opens Ask My Money. `compact` (when Today shows beside the month) keeps it to the icon on phones. */
export function AskButton({ onClick, compact }: { onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Ask My Money"
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-accent-bg px-2.5 text-[13px] font-semibold text-accent transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-95 sm:px-3"
    >
      <Sparkles className="h-4 w-4" />
      <span className={cx("pr-0.5", compact ? "hidden sm:inline" : "inline")}>Ask</span>
    </button>
  );
}

/** A question and its answer. `spoken`: asked by voice, so the answer is read out. */
type Turn = { id: number; question: string; q?: Question; answer: Answer | null; failed?: boolean; spoken?: boolean };

/** The conversation, kept while the app is open, moving between tabs included. */
const chat: { turns: Turn[]; seq: number } = { turns: [], seq: 0 };

/** Words from your own entries (shop names, people), never taken for typos. */
const wordsOf = (list: Transaction[]) => {
  const out = new Set<string>();
  for (const t of list) for (const w of normalize(`${t.note ?? ""} ${(t.labels ?? []).join(" ")} ${t.accountName ?? ""}`).split(" ")) if (w.length >= 4) out.add(w);
  return out;
};

/** Whether answers can be read out by a voice on this device (the voices load late in some browsers). */
function useLocalVoice() {
  const [has, setHas] = useState(() => !!localVoice());
  useEffect(() => onVoices(() => setHas(!!localVoice())), []);
  return has;
}

/**
 * Ask My Money: type a question about your money ("food last month", "can I
 * afford ₹20,000?", "where can I cut back?") and get the answer from your own
 * entries, accounts and payments, worked out on this device. Follow-ups carry
 * on from the answer before ("and October?"). Opens with this month so far.
 */
export function AskSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const editEntry = useAppStore((s) => s.editEntry);
  const [turns, setTurns] = useState<Turn[]>(chat.turns);
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const known = useRef<Set<string>>(new Set());
  // Voice: listening for a question, and reading answers out.
  const [micOk] = useState(canListen);
  const [onDevice, setOnDevice] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceUsed, setVoiceUsed] = useState(false);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const canTalk = useLocalVoice();
  const mic = useRef<Listening | null>(null);

  useEffect(() => {
    let live = true;
    void listensOnDevice().then((v) => live && setOnDevice(v));
    return () => {
      live = false;
    };
  }, []);
  // Nothing keeps listening or talking once the panel has gone.
  useEffect(
    () => () => {
      mic.current?.cancel();
      stopSpeaking();
    },
    [],
  );

  const save = (next: Turn[]) => {
    chat.turns = next;
    setTurns(next);
  };

  const readOut = (id: number, answer: Answer) => {
    if (speak(spokenAnswer(answer), () => setSpeakingId((cur) => (cur === id ? null : cur)))) setSpeakingId(id);
  };

  const quiet = () => {
    stopSpeaking();
    setSpeakingId(null);
  };

  /** Typed (and spoken) questions follow on from the last answer; suggestion chips are whole questions of their own. */
  const ask = async (raw: string, typed: boolean, spoken = false) => {
    const question = raw.trim();
    if (!question) return;
    setText("");
    setTrouble(null);
    quiet();
    if (!spoken) setVoiceUsed(false);
    const id = ++chat.seq;
    const prev = typed ? [...chat.turns].reverse().find((t) => t.q && t.answer)?.q : undefined;
    save([...chat.turns, { id, question, answer: null, spoken }]);
    const s = useAppStore.getState();
    const now = new Date();
    try {
      const q = parseQuestion(question, { accounts: s.accounts, categories: s.categories, labels: s.labels, known: known.current }, now, prev);
      const range = rangeFor(q, now);
      const entries = range ? await readEntriesBetween(range.from, range.to) : [];
      const keepAside = (s.plans.find((p) => p.id === "main") ?? s.plans[0])?.keepAside ?? 0;
      const answer = answerQuestion(q, {
        entries,
        accounts: s.accounts,
        bills: s.bills,
        incomes: s.incomes,
        investments: s.investments,
        loans: s.loans,
        budgets: s.budgets,
        keepAside,
        now,
      });
      save(chat.turns.map((t) => (t.id === id ? { ...t, q, answer } : t)));
      if (spoken) readOut(id, answer);
    } catch (e) {
      console.error("Answering a question failed", e);
      save(chat.turns.map((t) => (t.id === id ? { ...t, failed: true } : t)));
    }
  };

  const startListening = () => {
    setTrouble(null);
    quiet();
    wakeSpeech();
    const m = listen({
      onDevice,
      onText: setText,
      onEnd: (heard, error) => {
        mic.current = null;
        setListening(false);
        const problem = voiceTrouble(error, heard);
        if (problem) {
          setText("");
          setTrouble(problem);
        } else if (heard) void ask(heard, true, true);
      },
    });
    if (!m) {
      setTrouble("Voice didn't work just then. Try again, or type it.");
      return;
    }
    mic.current = m;
    setText("");
    setListening(true);
    setVoiceUsed(true);
  };

  const close = () => {
    mic.current?.cancel();
    mic.current = null;
    setListening(false);
    setText("");
    quiet();
    onClose();
  };

  // Keep the newest question and its answer in view.
  useEffect(() => {
    if (!open || !turns.length) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    end.current?.scrollIntoView({ block: "end", behavior: reduce ? "auto" : "smooth" });
  }, [turns, open]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (listening) return;
    void ask(text, true);
  };

  const working = turns.some((t) => !t.answer && !t.failed);
  const roundButton =
    "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary transition-[opacity,transform] duration-150 active:scale-95 disabled:opacity-40 disabled:active:scale-100";

  const footer = (
    <>
      {trouble && (
        <p role="alert" className="mb-2 text-center text-[13px] leading-snug text-warning">
          {trouble}
        </p>
      )}
      <form onSubmit={submit} className="flex items-center gap-2">
        <TextInput
          value={text}
          onChange={(e) => setText(e.target.value)}
          readOnly={listening}
          placeholder={listening ? "Listening…" : turns.length ? "Ask, or follow up" : "Ask about your money"}
          aria-label="Your question"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={200}
          className="h-11 flex-1 rounded-full text-[16px]"
        />
        {listening ? (
          <button type="button" onClick={() => mic.current?.stop()} aria-label="Stop listening" className={roundButton}>
            <span className="absolute inset-0 animate-ping rounded-full bg-primary opacity-30 motion-reduce:hidden" aria-hidden="true" />
            <Square className="h-4 w-4 fill-current" />
          </button>
        ) : text.trim() || !micOk ? (
          <button type="submit" disabled={!text.trim()} aria-label="Ask" className={roundButton}>
            <ArrowUp className="h-5 w-5" strokeWidth={2.4} />
          </button>
        ) : (
          <button type="button" onClick={startListening} aria-label="Ask by voice" className={roundButton}>
            <Mic className="h-5 w-5" />
          </button>
        )}
      </form>
      <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[11px] leading-snug text-ink-3">
        {voiceUsed && !onDevice ? (
          <>
            <Mic className="h-3 w-3 shrink-0" />
            Your browser's speech service turns your voice into text. Answers are worked out on this device.
          </>
        ) : (
          <>
            <Lock className="h-3 w-3 shrink-0" />
            {listening ? "Listening on this device. Nothing is sent anywhere." : "Worked out on this device. Nothing is sent anywhere."}
          </>
        )}
      </p>
    </>
  );

  return (
    <Sheet open={open} onClose={close} title="Ask My Money" footer={footer}>
      <MonthSoFar
        onEntries={(list) => {
          known.current = wordsOf(list);
        }}
      />
      {turns.length === 0 && (
        <div className="mt-5">
          <p className="mb-2 text-[13px] font-medium text-ink-2">Try asking</p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <Chip key={s} onClick={() => void ask(s, false)}>
                {s}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {turns.map((t, i) => (
        <TurnView
          key={t.id}
          turn={t}
          last={i === turns.length - 1}
          speaking={speakingId === t.id}
          onSpeak={canTalk && t.answer ? () => (speakingId === t.id ? quiet() : t.answer && readOut(t.id, t.answer)) : undefined}
          onAsk={(s) => void ask(s, false)}
          onOpenEntry={editEntry}
        />
      ))}
      {turns.length > 0 && !working && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => {
              quiet();
              save([]);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-2 transition-colors hover:bg-surface-2 active:bg-surface-2"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Start over
          </button>
        </div>
      )}
      <div ref={end} className="h-1" />
    </Sheet>
  );
}

const POINT_ICON: Record<RecapPoint["icon"], LucideIcon> = {
  down: TrendingDown,
  up: TrendingUp,
  due: CalendarClock,
  kept: PiggyBank,
  budget: Target,
  big: Receipt,
  spent: Wallet,
  double: Copy,
  repeat: Repeat,
  forecast: Gauge,
  idea: Lightbulb,
  goal: Flag,
};

const pointTone = (p: RecapPoint) => (p.tone === "good" ? "text-income" : p.tone === "warn" ? "text-warning" : "text-ink-3");

function Points({ points }: { points: RecapPoint[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {points.map((p) => {
        const Icon = POINT_ICON[p.icon];
        return (
          <li key={p.text} className="flex items-start gap-2.5 text-[14px] leading-snug text-ink">
            <Icon className={cx("mt-0.5 h-4 w-4 shrink-0", pointTone(p))} />
            <span>{p.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** This month in a few lines, kept live while the panel is open. The three months before give "usual". */
function MonthSoFar({ onEntries }: { onEntries: (list: Transaction[]) => void }) {
  const bills = useAppStore((s) => s.bills);
  const budgets = useAppStore((s) => s.budgets);
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const current = useMonthEntries(y, m);
  const past = usePastMonthsEntries(y, m, 3);
  const all = useMemo(() => (current && past && !past.loading ? [...current, ...past.txns] : null), [current, past]);
  const points = useMemo(() => (all ? monthRecap(all, bills, budgets, y, m, new Date()) : null), [all, bills, budgets, y, m]);
  const report = useRef(onEntries);
  useEffect(() => {
    report.current = onEntries;
  }, [onEntries]);
  useEffect(() => {
    if (all) report.current(all);
  }, [all]);

  return (
    <section className="rounded-2xl bg-surface-2 px-3.5 py-3">
      <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-3">{monthLabel(y, m).split(" ")[0]} so far</p>
      {points === null ? (
        <SkeletonRows count={3} />
      ) : points.length === 0 ? (
        <p className="text-[14px] text-ink-2">Nothing logged this month yet.</p>
      ) : (
        <Points points={points} />
      )}
    </section>
  );
}

const rowTone = (r: AnswerRow) => (r.tone === "warning" ? "inherit" : r.tone ?? "neutral");

const SHARE_FILL: Record<NonNullable<AnswerRow["tone"]>, string> = {
  expense: "bg-chart-spent",
  income: "bg-chart-left",
  invest: "bg-chart-invest",
  neutral: "bg-ink-3",
  warning: "bg-warning",
};

const BAR_FILL: Record<Chart["tone"], string> = { expense: "bg-chart-spent", income: "bg-chart-left", invest: "bg-chart-invest" };

/** Height of an answer's chart, in px. */
const CHART_H = 104;
/** The surface-coloured gap between a bar's parts. */
const GAP = 2;

/**
 * Bars over months or days, in the look of Month by month: tap (or hover) a
 * bar for its figure. A dashed line marks the usual or the average; the
 * lighter top of a bar is what's still expected.
 */
function AnswerChart({ chart }: { chart: Chart }) {
  const n = chart.bars.length;
  const onAt = chart.bars.findIndex((b) => b.on);
  const [picked, setPicked] = useState(onAt >= 0 ? onAt : n - 1);
  const shown = chart.bars[Math.min(picked, n - 1)];
  const top = niceTop(Math.max(...chart.bars.map((b) => b.value + (b.extra ?? 0)), chart.line?.value ?? 0));
  const px = (v: number) => (Math.max(0, v) / top) * CHART_H;
  // Day labels thin out: every 5th of a month, every 3rd past twelve.
  const every = n > 20 ? 5 : n > 12 ? 3 : 1;
  const hasExtra = chart.bars.some((b) => (b.extra ?? 0) > 0);
  const fill = BAR_FILL[chart.tone];

  return (
    <div className="mt-3 rounded-2xl border border-line px-3 pb-2.5 pt-3">
      <p className="text-[13px] font-semibold text-ink" aria-live="polite">
        {shown.title}
      </p>
      <div className="mt-3 flex">
        <div className="relative w-10 shrink-0" style={{ height: CHART_H }} aria-hidden="true">
          {[top, top / 2].map((v) => (
            <span key={v} className="absolute right-1.5 translate-y-1/2 text-[11px] tabular-nums text-ink-3" style={{ bottom: px(v) }}>
              {compactRupees(v)}
            </span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height: CHART_H }}>
          {[top, top / 2].map((v) => (
            <div key={v} className="absolute inset-x-0 border-t border-line" style={{ bottom: px(v) }} aria-hidden="true" />
          ))}
          <div className="absolute inset-x-0 bottom-0 border-t border-line-strong" aria-hidden="true" />
          <div className="relative flex h-full" role="group" aria-label="Chart: tap a bar for its figure">
            {chart.bars.map((b, i) => {
              const on = i === picked;
              const h = px(b.value);
              const xh = px(b.extra ?? 0);
              return (
                <button
                  key={`${b.label}-${i}`}
                  type="button"
                  onClick={() => setPicked(i)}
                  onFocus={() => setPicked(i)}
                  onPointerEnter={(e) => e.pointerType === "mouse" && setPicked(i)}
                  aria-pressed={on}
                  aria-label={b.title}
                  className={cx("relative flex h-full min-w-0 flex-1 flex-col-reverse items-center justify-start rounded-t-md transition-colors", on && "bg-surface-2")}
                >
                  <span className="animate-grow-y flex w-[60%] max-w-[22px] flex-col-reverse" style={{ gap: GAP, animationDelay: `${Math.min(i, 12) * 30}ms` }} aria-hidden="true">
                    {h >= 1 && <span className={cx("block w-full", fill, xh < 1 && "rounded-t-[4px]")} style={{ height: Math.max(1, h) }} />}
                    {xh >= 1 && <span className={cx("block w-full rounded-t-[4px] opacity-35", fill)} style={{ height: Math.max(1, xh - (h >= 1 ? GAP : 0)) }} />}
                  </span>
                </button>
              );
            })}
          </div>
          {chart.line && chart.line.value > 0 && (
            <div className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-ink-2" style={{ bottom: px(chart.line.value) }} aria-hidden="true" />
          )}
        </div>
      </div>
      <div className="flex pl-10" aria-hidden="true">
        {chart.bars.map((b, i) => (
          <span key={`${b.label}-${i}`} className={cx("min-w-0 flex-1 overflow-hidden pt-1.5 text-center text-[11px]", i === picked ? "font-semibold text-ink" : "text-ink-3")}>
            {i === picked || (i % every === 0 && (every === 1 || Math.abs(i - picked) > 1)) ? b.label : ""}
          </span>
        ))}
      </div>
      {(chart.line || hasExtra) && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
          {chart.line && chart.line.value > 0 && (
            <span className="flex items-center gap-1.5">
              <span className="w-3.5 border-t-[1.5px] border-dashed border-ink-2" aria-hidden="true" />
              {chart.line.label} {rupees(chart.line.value)}
            </span>
          )}
          {hasExtra && (
            <span className="flex items-center gap-1.5">
              <span className={cx("h-2 w-2 rounded-[2px] opacity-35", fill)} aria-hidden="true" />
              {chart.extraLabel ?? "Expected"}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function TurnView({
  turn,
  last,
  speaking,
  onSpeak,
  onAsk,
  onOpenEntry,
}: {
  turn: Turn;
  last: boolean;
  speaking: boolean;
  /** Reads the answer out, or stops it; missing when there's no voice on this device to do it. */
  onSpeak?: () => void;
  onAsk: (q: string) => void;
  onOpenEntry: (t: Transaction) => void;
}) {
  const a = turn.answer;
  const fixes = turn.q?.fixes;
  return (
    <div className="mt-5">
      <div className="flex flex-col items-end">
        <p className="max-w-[85%] break-words rounded-[20px] rounded-br-md bg-primary px-3.5 py-2 text-[15px] leading-snug text-on-primary">
          {turn.spoken && <Mic className="mr-1.5 inline h-3.5 w-3.5 -translate-y-px opacity-70" aria-label="Asked by voice" />}
          {turn.question}
        </p>
        {fixes && fixes.length > 0 && (
          <p className="mt-1 max-w-[85%] text-right text-[12px] text-ink-3">Read {fixes.map(([from, to]) => `“${from}” as “${to}”`).join(", ")}</p>
        )}
      </div>
      <div className="mt-3" aria-live="polite">
        {turn.failed ? (
          <p className="text-[14px] text-danger">Couldn't read your entries just now. Try again.</p>
        ) : !a ? (
          <span className="inline-flex gap-1 py-2" aria-label="Working it out">
            {[0, 1, 2].map((i) => (
              <span key={i} className="h-2 w-2 animate-pulse rounded-full bg-ink-3" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </span>
        ) : (
          <>
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 text-[15px] leading-snug text-ink">{a.text}</p>
              {onSpeak && (
                <button
                  type="button"
                  onClick={onSpeak}
                  aria-label={speaking ? "Stop reading out" : "Read out"}
                  aria-pressed={speaking}
                  className={cx(
                    "-mr-1.5 -mt-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-surface-2",
                    speaking ? "text-accent" : "text-ink-3 hover:text-ink",
                  )}
                >
                  {speaking ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              )}
            </div>
            {a.note && <p className="mt-1 text-[13px] leading-snug text-ink-2">{a.note}</p>}
            {a.points && a.points.length > 0 && (
              <div className="mt-3">
                <Points points={a.points} />
              </div>
            )}
            {a.chart && a.chart.bars.length > 0 && <AnswerChart chart={a.chart} />}
            {a.rows && a.rows.length > 0 && (
              <ul className="mt-3 divide-y divide-line rounded-2xl border border-line px-3.5">
                {a.rows.map((r, i) => (
                  <li key={`${r.label}-${i}`} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-ink">{r.label}</span>
                      {r.sub && <span className={cx("block truncate text-[12px]", r.tone === "warning" ? "text-warning" : "text-ink-3")}>{r.sub}</span>}
                      {r.share !== undefined && (
                        <span className="mt-1.5 block h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                          <span className={cx("block h-full rounded-full", SHARE_FILL[r.tone ?? "neutral"])} style={{ width: `${Math.max(2, Math.min(1, r.share) * 100)}%` }} />
                        </span>
                      )}
                    </span>
                    <Money value={r.amount} sign={r.sign} tone={rowTone(r)} className={cx("shrink-0 text-[14px] font-semibold", r.tone === "warning" && "text-warning")} />
                  </li>
                ))}
              </ul>
            )}
            {a.entries && a.entries.length > 0 && (
              <div className="mt-2 divide-y divide-line">
                {a.entries.map((t) => (
                  <EntryRow key={t.id} t={t} showDate onOpen={onOpenEntry} />
                ))}
              </div>
            )}
            {!!a.more && <p className="mt-1 text-[12px] text-ink-3">and {a.more} more</p>}
            {last && a.followUps.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {a.followUps.map((f) => (
                  <Chip key={f} onClick={() => onAsk(f)}>
                    {f}
                  </Chip>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
