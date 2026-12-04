import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Copy } from "lucide-react";
import { Button, Card, CardHeader } from "../../components/ui";

/** A date the way SBI writes it in messages: 04Dec26. */
const smsDate = (d: Date) =>
  `${String(d.getDate()).padStart(2, "0")}${d.toLocaleString("en-US", { month: "short" })}${String(d.getFullYear()).slice(2)}`;

const Key = ({ children }: { children: string }) => <span className="font-semibold text-ink">{children}</span>;
const Word = ({ children }: { children: string }) => (
  <span className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[13px] text-ink">{children}</span>
);

/**
 * Settings → Quick add from bank messages: what it does, a sample to try,
 * and the iPhone Shortcuts steps. The link is /add#sms=<message>; see
 * screens/QuickAdd and lib/smsQuickAdd.
 */
export function QuickAddSection() {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}${import.meta.env.BASE_URL}add#sms=`;

  const tryIt = () => {
    const sample = `Dear UPI user A/C X1234 debited by 249.0 on date ${smsDate(new Date())} trf to SWIGGY Refno 412345678901. -SBI`;
    navigate({ pathname: "/add", hash: `sms=${encodeURIComponent(sample)}` });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // No clipboard here (e.g. not https): let them copy it by hand.
      window.prompt("Copy this link:", link);
    }
  };

  return (
    <Card>
      <CardHeader title="Quick add from bank messages" sub="Your iPhone opens the entry already filled in" />
      <p className="text-[14px] leading-relaxed text-ink-2">
        When your bank or card texts you about a payment, one tap opens Add entry with the amount, account and shop
        filled in. You pick the category and save. The message stays on your phone.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={tryIt}>
          Try it
        </Button>
        <Button size="sm" icon={copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} onClick={() => void copy()}>
          {copied ? "Copied" : "Copy link for Shortcuts"}
        </Button>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer select-none text-[14px] font-semibold text-ink">Set it up on iPhone (once)</summary>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-[14px] leading-relaxed text-ink-2">
          <li>
            Tap <Key>Copy link for Shortcuts</Key> above.
          </li>
          <li>
            Open the <Key>Shortcuts</Key> app → <Key>Automation</Key> → <Key>+</Key> → <Key>Message</Key>.
          </li>
          <li>
            Set <Key>Message Contains</Key> to <Word>debited</Word>. Choose <Key>Run After Confirmation</Key>, so a tap on
            the notification adds it. Then <Key>Next</Key> → <Key>New Blank Automation</Key>.
          </li>
          <li>
            Add the action <Key>URL Encode</Key>. Tap its input and choose <Key>Shortcut Input</Key> (the message).
          </li>
          <li>
            Add the action <Key>Text</Key>: paste the link, then straight after it insert <Key>URL Encoded Text</Key>.
          </li>
          <li>
            Add the action <Key>Open URLs</Key>. Done.
          </li>
          <li>
            Make two more the same way with <Word>spent</Word> (card payments) and <Word>credited</Word> (money in).
          </li>
          <li>
            Pay from a PhonePe wallet? Its messages say “paid”, so make one more with <Word>via PhonePe wallet</Word>.
            Top-ups don't need one: the app logs its auto top-up itself.
          </li>
        </ol>
        <p className="mt-3 text-[13px] leading-relaxed text-ink-3">
          Payments the app already counts by itself (daily gold, Jio, wallet top-ups) or that you've already added are
          flagged in the form, so nothing gets counted twice. When the message gives the balance left, the form says
          whether the app's balance matches it.
        </p>
      </details>
    </Card>
  );
}
