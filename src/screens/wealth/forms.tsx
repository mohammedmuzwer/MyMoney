import { useEffect, useState } from "react";
import { ArrowDownToLine, ChevronRight, Search, X } from "lucide-react";
import {
  INVESTMENT_TYPES,
  deleteGoal,
  deleteInsurance,
  deleteInvestment,
  deleteLoan,
  investedIn,
  saveGoal,
  saveInsurance,
  saveInvestment,
  saveLoan,
  sipAmountOf,
  sipEndDate,
} from "../../lib/wealth";
import { searchFunds, tidyFundName, type FundMatch } from "../../lib/funds";
import { rateRatio, worldPrice, type Metal } from "../../lib/metals";
import { parseAmount, rupees, shortDate } from "../../lib/format";
import { toDateInput } from "../../lib/entries";
import type { Goal, Insurance, Investment, Loan, UpcomingBill } from "../../lib/types";
import { defaultAccount, useAppStore } from "../../lib/store";
import { AccountPicker, ErrorNote, Field, FormFooter, MoneyInput, Segmented, Select, Sheet, TextInput } from "../../components/ui";
import { cx, inputClass } from "../../components/styles";

const num = (s: string) => (s.trim() === "" ? 0 : parseAmount(s));
const str = (n: number | undefined) => (n ? String(n) : "");

/** Run a save/delete, showing an error instead of throwing. */
function useSubmit(onDone: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>, failMsg = "Couldn't save. Try again.") => {
    setSaving(true);
    setError("");
    try {
      await fn();
      onDone();
    } catch (e) {
      console.error(failMsg, e);
      setError(failMsg);
      setSaving(false);
    }
  };
  return { saving, error, setError, run };
}

// ─── Investment ───────────────────────────────────

export function InvestmentForm({ open, onClose, item }: { open: boolean; onClose: () => void; item: Investment | null }) {
  return (
    <Sheet open={open} onClose={onClose} title={item ? "Edit investment" : "Add investment"}>
      {open && <InvestmentBody item={item} onDone={onClose} />}
    </Sheet>
  );
}

function InvestmentBody({ item, onDone }: { item: Investment | null; onDone: () => void }) {
  const [type, setType] = useState<Investment["type"]>(item?.type ?? "mutual_fund");
  const [name, setName] = useState(item?.name ?? "");
  const [schemeCode, setSchemeCode] = useState<number | undefined>(item?.schemeCode);
  // How it's invested: a monthly SIP, a daily SIP (e.g. daily gold), or once.
  const [plan, setPlan] = useState<"sip" | "daily" | "lumpsum">(() => {
    if (!item) return "sip";
    if ((item.subType ?? "").toLowerCase() !== "sip") return item.type === "mutual_fund" && !item.subType ? "sip" : "lumpsum";
    return item.sipFrequency === "daily" ? "daily" : "sip";
  });
  const [sip, setSip] = useState(str(item ? sipAmountOf(item) : 0));
  const [startDate, setStartDate] = useState(item?.startDate || toDateInput(new Date()));
  const [invested, setInvested] = useState(str(item?.investedAmount));
  const [current, setCurrent] = useState(str(item?.currentValue));
  const [units, setUnits] = useState(str(item?.units));
  const [payYears, setPayYears] = useState(str(item?.payYears));
  const [grams, setGrams] = useState(str(item?.grams));
  const { saving, error, setError, run } = useSubmit(onDone);
  const openWithdraw = useAppStore((s) => s.openWithdraw);
  const mainAccount = defaultAccount(useAppStore((s) => s.accounts));
  const isMF = type === "mutual_fund";
  const metal: Metal | null = type === "gold" || type === "silver" ? type : null;
  // Today's world price for gold or silver, to check the grams against.
  const [world, setWorld] = useState<{ metal: Metal; perGram: number } | null>(null);
  useEffect(() => {
    if (!metal) return;
    let stale = false;
    void worldPrice(metal).then((p) => {
      if (p && !stale) setWorld({ metal, perGram: p.perGram });
    });
    return () => {
      stale = true;
    };
  }, [metal]);
  const appRate = metal && world?.metal === metal && item?.type === metal && item.priceRatio ? world.perGram * item.priceRatio : 0;
  const canSip = type !== "stocks";
  const isSip = canSip && plan !== "lumpsum";
  const daily = isSip && plan === "daily";
  // A monthly SIP or plan paid for a set number of years, like a 5-year premium term.
  const years = payYears.trim() === "" ? 0 : Number(payYears.trim());
  const lastPayment = isSip && !daily && Number.isInteger(years) && years > 0 ? sipEndDate({ startDate, payYears: years }) : null;

  const save = () => {
    if (!name.trim()) return setError(isMF ? "Search for the fund or type its name." : "Give it a name.");
    const values = { sip: num(sip), invested: num(invested), current: num(current), units: num(units), grams: metal ? num(grams) : 0 };
    if (Object.values(values).some((v) => !Number.isFinite(v))) return setError("Amounts must be numbers.");
    if (isSip && values.sip <= 0) return setError(daily ? "Enter the amount invested each day." : "Enter the monthly SIP amount.");
    if (!isSip && values.invested <= 0) return setError("Enter how much you put in.");
    if (isSip && !daily && payYears.trim() !== "" && !(Number.isInteger(years) && years > 0 && years <= 50))
      return setError("Enter the years as a whole number, like 5, or leave it empty.");
    // Gold or silver with grams follows the live price, at your app's rate:
    // worked out from the grams and value you type (see lib/metals).
    let metalFields: Pick<Investment, "grams" | "gramsPutIn" | "priceRatio"> = {};
    if (metal && values.grams > 0) {
      if (values.current <= 0) return setError(`Enter the value your app shows too, so the ${metal} rate matches it.`);
      const same = !!item && item.type === type && item.grams === values.grams && item.currentValue === values.current;
      let priceRatio = same ? item.priceRatio : undefined;
      if (!same && world?.metal === metal) {
        const ratio = rateRatio(values.current, values.grams, world.perGram);
        if (!ratio) return setError(`That's ${rupees(values.current / values.grams)} a gram, far from today's ${metal} price. Check the grams and the value.`);
        priceRatio = ratio;
      }
      const putIn = investedIn({
        investedAmount: values.invested,
        sipAmount: isSip ? values.sip : 0,
        sipFrequency: daily ? "daily" : "monthly",
        startDate,
        payYears: lastPayment ? years : undefined,
        takenOut: item?.takenOut,
      } as Investment);
      const keepPutIn = same && (item.investedAmount ?? 0) === values.invested && item.gramsPutIn !== undefined;
      metalFields = { grams: values.grams, gramsPutIn: keepPutIn ? item.gramsPutIn : Math.round(putIn * 100) / 100, priceRatio };
    }
    void run(() =>
      saveInvestment(
        {
          name: name.trim(),
          type,
          subType: isSip ? "sip" : "lumpsum",
          sipFrequency: isSip ? (daily ? "daily" : "monthly") : undefined,
          schemeCode: isMF ? schemeCode : undefined,
          sipAmount: isSip ? values.sip : 0,
          monthlySipAmount: isSip && !daily ? values.sip : 0,
          investedAmount: values.invested,
          currentValue: values.current || values.invested,
          units: values.units || undefined,
          startDate,
          payYears: lastPayment ? years : undefined,
          ...metalFields,
        },
        item,
      ),
    );
  };

  const remove = () => {
    if (!item || !window.confirm(`Delete ${item.name}? Its recurring SIP payment is removed too.`)) return;
    void run(() => deleteInvestment(item), "Couldn't delete. Try again.");
  };

  const estimate = isSip && !num(invested) && num(sip) > 0
    ? investedIn({ sipAmount: num(sip), startDate, sipFrequency: daily ? "daily" : "monthly", payYears: lastPayment ? years : undefined } as Investment)
    : 0;

  return (
    <div>
      {item && (item.currentValue ?? 0) > 0 && (
        <button
          type="button"
          onClick={() => {
            onDone();
            openWithdraw(item.id);
          }}
          className="mb-5 flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left transition-colors hover:border-line-strong"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-invest-bg text-invest" aria-hidden="true">
            <ArrowDownToLine className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-ink">Take money out</span>
            <span className="block text-[13px] text-ink-3">
              Sold or redeemed some? Move it to {mainAccount ? mainAccount.name : "an account"} or another account.
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" />
        </button>
      )}
      <Field label="Type">
        <Segmented options={INVESTMENT_TYPES.map((t) => ({ value: t.value, label: t.label }))} value={type} onChange={setType} size="sm" />
      </Field>
      {isMF ? (
        <FundSearch name={name} onPick={(f) => { setName(tidyFundName(f.schemeName)); setSchemeCode(f.schemeCode); }} onType={(v) => { setName(v); setSchemeCode(undefined); }} />
      ) : (
        <Field label="Name" htmlFor="inv-name">
          <TextInput
            id="inv-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={type === "stocks" ? "Reliance shares" : type === "gold" ? "PhonePe Gold" : type === "silver" ? "Augmont Silver" : type === "insurance_plan" ? "LIC Jeevan Anand" : "SBI FD"}
          />
        </Field>
      )}
      {canSip && (
        <Field label="How you invest">
          <Segmented
            options={[
              { value: "sip", label: "Monthly SIP" },
              { value: "daily", label: "Daily SIP" },
              { value: "lumpsum", label: "One-time" },
            ]}
            value={plan}
            onChange={setPlan}
            size="sm"
          />
        </Field>
      )}
      <div className="grid gap-x-3 sm:grid-cols-2">
        {isSip && (
          <Field
            label={daily ? "Amount each day" : "SIP per month"}
            htmlFor="inv-sip"
            hint={
              daily
                ? "Taken from its account every day: once that account is set, the app logs it as it goes."
                : "Shows up as a recurring payment each month."
            }
          >
            <MoneyInput id="inv-sip" value={sip} onChange={setSip} placeholder={daily ? "60" : "5,000"} />
          </Field>
        )}
        <Field label={isSip ? "SIP start date" : "Date invested"} htmlFor="inv-start">
          <TextInput id="inv-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        {isSip && !daily && (
          <Field
            label={type === "insurance_plan" ? "Premium paying term (years)" : "Pay for how many years"}
            htmlFor="inv-years"
            hint={
              lastPayment
                ? `Last payment ${shortDate(lastPayment)} ${lastPayment.getFullYear()}. It keeps growing after.`
                : "Leave empty if it keeps going."
            }
          >
            <TextInput id="inv-years" inputMode="numeric" value={payYears} onChange={(e) => setPayYears(e.target.value)} placeholder="Keeps going" />
          </Field>
        )}
        <Field
          label={isSip ? "Total put in so far" : "Amount put in"}
          htmlFor="inv-invested"
          hint={
            [
              estimate ? `Leave blank to estimate (${rupees(estimate)}).` : null,
              item?.takenOut && item.takenOut >= 0.01 ? `${rupees(item.takenOut)} of it has been taken out since.` : null,
            ]
              .filter(Boolean)
              .join(" ") || undefined
          }
        >
          <MoneyInput id="inv-invested" value={invested} onChange={setInvested} placeholder="0" />
        </Field>
        <Field
          label="Value now"
          htmlFor="inv-current"
          hint={metal && grams.trim() ? "From the same screen in your app as the grams." : "From your app or statement."}
        >
          <MoneyInput id="inv-current" value={current} onChange={setCurrent} placeholder="0" />
        </Field>
        {metal && (
          <Field
            label={`${metal === "gold" ? "Gold" : "Silver"} held (grams)`}
            htmlFor="inv-grams"
            hint={
              appRate
                ? `Your app's rate now: ${rupees(appRate)} a gram. The value follows the live price by itself.`
                : "From your app, like Gold in Locker. Then the value follows the live price by itself."
            }
          >
            <TextInput id="inv-grams" inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} placeholder="0.3886" />
          </Field>
        )}
        {isMF && (
          <Field label="Units held (optional)" htmlFor="inv-units" hint="Lets Refresh price update the value for you.">
            <TextInput id="inv-units" inputMode="decimal" value={units} onChange={(e) => setUnits(e.target.value)} placeholder="152.34" />
          </Field>
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={item ? remove : undefined} />
    </div>
  );
}

function FundSearch({ name, onPick, onType }: { name: string; onPick: (f: FundMatch) => void; onType: (v: string) => void }) {
  const [query, setQuery] = useState(name);
  const [results, setResults] = useState<FundMatch[]>([]);
  const [state, setState] = useState<"idle" | "searching" | "failed">("idle");
  const [picked, setPicked] = useState(!!name);

  useEffect(() => {
    if (picked || query.trim().length < 3) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setState("searching");
      searchFunds(query)
        .then((r) => !cancelled && (setResults(r), setState("idle")))
        .catch(() => !cancelled && (setResults([]), setState("failed")));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, picked]);

  const showList = !picked && query.trim().length >= 3;

  return (
    <Field
      label="Fund"
      htmlFor="inv-fund"
      hint={state === "failed" ? "Search isn't reachable right now. Type the fund name instead." : picked ? undefined : "Type at least 3 letters, e.g. Parag Parikh."}
    >
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
        <input
          id="inv-fund"
          value={query}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setPicked(false);
            onType(e.target.value);
          }}
          placeholder="Search mutual funds"
          className={cx(inputClass, "pl-9 pr-9")}
        />
        {query && (
          <button type="button" aria-label="Clear" onClick={() => { setQuery(""); setPicked(false); setResults([]); onType(""); }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-ink-3 hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
      {showList && (
        <ul className="mt-1 max-h-56 overflow-y-auto rounded-xl border border-line bg-surface">
          {state === "searching" && <li className="px-3 py-2 text-[13px] text-ink-3">Searching…</li>}
          {state !== "searching" && results.length === 0 && state !== "failed" && (
            <li className="px-3 py-2 text-[13px] text-ink-3">No funds found. You can keep the name as typed.</li>
          )}
          {results.map((f) => (
            <li key={f.schemeCode}>
              <button
                type="button"
                onClick={() => {
                  setQuery(tidyFundName(f.schemeName));
                  setPicked(true);
                  setResults([]);
                  onPick(f);
                }}
                className="w-full px-3 py-2 text-left text-[13px] text-ink hover:bg-surface-2"
              >
                {f.schemeName}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Field>
  );
}

// ─── Loan ─────────────────────────────────────────

export function LoanForm({ open, onClose, item }: { open: boolean; onClose: () => void; item: Loan | null }) {
  return (
    <Sheet open={open} onClose={onClose} title={item ? "Edit loan" : "Add loan"}>
      {open && <LoanBody item={item} onDone={onClose} />}
    </Sheet>
  );
}

function LoanBody({ item, onDone }: { item: Loan | null; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [type, setType] = useState<Loan["type"]>(item?.type ?? "home");
  const [lender, setLender] = useState(item?.lender ?? "");
  const [total, setTotal] = useState(str(item?.totalAmount));
  const [outstanding, setOutstanding] = useState(str(item?.outstanding));
  const [emi, setEmi] = useState(str(item?.emiAmount));
  const [dueDay, setDueDay] = useState(item?.dueDate || "5");
  const [rate, setRate] = useState(str(item?.interestRate));
  const { saving, error, setError, run } = useSubmit(onDone);

  const save = () => {
    const v = { total: num(total), outstanding: num(outstanding), emi: num(emi), rate: num(rate) };
    if (!name.trim()) return setError("Give the loan a name.");
    if (Object.values(v).some((x) => !Number.isFinite(x))) return setError("Amounts must be numbers.");
    if (v.outstanding <= 0) return setError("Enter how much you still owe.");
    void run(() =>
      saveLoan(
        {
          name: name.trim(),
          type,
          lender: lender.trim(),
          totalAmount: v.total || v.outstanding,
          outstanding: v.outstanding,
          emiAmount: v.emi,
          dueDate: dueDay,
          interestRate: v.rate || undefined,
        },
        item,
      ),
    );
  };

  const remove = () => {
    if (!item || !window.confirm(`Delete ${item.name}? Its recurring EMI is removed too.`)) return;
    void run(() => deleteLoan(item), "Couldn't delete. Try again.");
  };

  return (
    <div>
      <Field label="Type">
        <Segmented
          options={[{ value: "home", label: "Home" }, { value: "vehicle", label: "Vehicle" }, { value: "personal", label: "Personal" }]}
          value={type}
          onChange={setType}
          size="sm"
        />
      </Field>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label="Name" htmlFor="loan-name">
          <TextInput id="loan-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Home loan" />
        </Field>
        <Field label="Lender" htmlFor="loan-lender">
          <TextInput id="loan-lender" value={lender} onChange={(e) => setLender(e.target.value)} placeholder="SBI" />
        </Field>
        <Field label="Loan amount" htmlFor="loan-total">
          <MoneyInput id="loan-total" value={total} onChange={setTotal} placeholder="25,00,000" />
        </Field>
        <Field label="Still owed" htmlFor="loan-out">
          <MoneyInput id="loan-out" value={outstanding} onChange={setOutstanding} placeholder="8,40,000" />
        </Field>
        <Field label="EMI per month" htmlFor="loan-emi" hint="Shows up as a recurring payment.">
          <MoneyInput id="loan-emi" value={emi} onChange={setEmi} placeholder="12,000" />
        </Field>
        <Field label="EMI due on" htmlFor="loan-due">
          <Select id="loan-due" value={dueDay} onChange={(e) => setDueDay(e.target.value)}>
            {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
              <option key={d} value={d}>Day {d} of the month</option>
            ))}
          </Select>
        </Field>
        <Field label="Interest rate % (optional)" htmlFor="loan-rate">
          <TextInput id="loan-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="8.5" />
        </Field>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={item ? remove : undefined} />
    </div>
  );
}

// ─── Insurance ────────────────────────────────────

export function InsuranceForm({ open, onClose, item }: { open: boolean; onClose: () => void; item: Insurance | null }) {
  return (
    <Sheet open={open} onClose={onClose} title={item ? "Edit policy" : "Add insurance"}>
      {open && <InsuranceBody item={item} onDone={onClose} />}
    </Sheet>
  );
}

function InsuranceBody({ item, onDone }: { item: Insurance | null; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [type, setType] = useState<Insurance["type"]>(item?.type ?? "health");
  const [provider, setProvider] = useState(item?.provider ?? "");
  const [cover, setCover] = useState(str(item?.coverAmount));
  const [premium, setPremium] = useState(str(item?.premium));
  const [frequency, setFrequency] = useState<Insurance["premiumFrequency"]>(item?.premiumFrequency ?? "yearly");
  const [renewal, setRenewal] = useState(item?.renewalDate ?? "");
  const [members, setMembers] = useState(item?.insuredMembers ?? "");
  const [lastPremium, setLastPremium] = useState(item?.premiumEndDate ?? "");
  const accounts = useAppStore((s) => s.accounts);
  const bills = useAppStore((s) => s.bills);
  const linked = item ? bills.find((b) => b.linkedInsuranceId === item.id) : undefined;
  const [accountId, setAccountId] = useState(item?.accountId || linked?.accountId || defaultAccount(accounts)?.id || "");
  const { saving, error, setError, run } = useSubmit(onDone);

  // The recurring payment the premium goes through: the policy's own, or one
  // you added yourself before ("Health insurance"), so it's counted once.
  const choices = bills.filter(
    (b) =>
      (b.type === "insurance" || b.category === "Insurance") &&
      !b.linkedLoanId &&
      !b.linkedInvestmentId &&
      (!b.linkedInsuranceId || b.linkedInsuranceId === item?.id),
  );
  // Until picked: one of yours for the same premium, unless the policy's own one has payments.
  const [picked, setPicked] = useState<string | null>(null);
  const twin = choices.find((b) => !b.linkedInsuranceId && Math.abs(b.amount - num(premium)) < 0.005);
  const billChoice = picked ?? (linked?.lastPaidDate ? linked.id : twin?.id ?? linked?.id ?? "new");
  const chosenBill = choices.find((b) => b.id === billChoice);
  const billLabel = (b: UpcomingBill) => [b.name, rupees(b.amount), b.accountName].filter(Boolean).join(" · ");

  const save = () => {
    const v = { cover: num(cover), premium: num(premium) };
    if (!name.trim()) return setError("Give the policy a name.");
    if (!Number.isFinite(v.cover) || !Number.isFinite(v.premium)) return setError("Amounts must be numbers.");
    if (lastPremium && renewal && lastPremium < renewal.slice(0, 10) && !item?.premiumEndDate)
      return setError("The last premium is before the renewal date. Check the dates.");
    const account = accounts.find((a) => a.id === accountId);
    void run(() =>
      saveInsurance(
        {
          name: name.trim(),
          type,
          provider: provider.trim(),
          coverAmount: v.cover,
          premium: v.premium,
          premiumFrequency: frequency,
          renewalDate: renewal,
          insuredMembers: members.trim() || undefined,
          accountId: account?.id,
          accountName: account?.name,
          premiumEndDate: lastPremium || undefined,
        },
        item,
        billChoice === "new" ? undefined : billChoice,
      ),
    );
  };

  const remove = () => {
    if (!item || !window.confirm(`Delete ${item.name}? Its recurring premium is removed too.`)) return;
    void run(() => deleteInsurance(item), "Couldn't delete. Try again.");
  };

  return (
    <div>
      <Field label="Type">
        <Segmented options={[{ value: "health", label: "Health" }, { value: "term", label: "Term life" }]} value={type} onChange={setType} size="sm" />
      </Field>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label="Policy name" htmlFor="ins-name">
          <TextInput id="ins-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Family health cover" />
        </Field>
        <Field label="Insurer" htmlFor="ins-provider">
          <TextInput id="ins-provider" value={provider} onChange={(e) => setProvider(e.target.value)} placeholder="Star Health" />
        </Field>
        <Field label="Cover amount" htmlFor="ins-cover">
          <MoneyInput id="ins-cover" value={cover} onChange={setCover} placeholder="10,00,000" />
        </Field>
        <Field label="Premium" htmlFor="ins-premium" hint="Shows up as a recurring payment.">
          <MoneyInput id="ins-premium" value={premium} onChange={setPremium} placeholder="14,000" />
        </Field>
        <Field label="Premium paid">
          <Segmented
            options={[{ value: "monthly", label: "Monthly" }, { value: "quarterly", label: "Quarterly" }, { value: "yearly", label: "Yearly" }]}
            value={frequency}
            onChange={setFrequency}
            size="sm"
          />
        </Field>
        <Field label="Renewal date" htmlFor="ins-renewal">
          <TextInput id="ins-renewal" type="date" value={renewal} onChange={(e) => setRenewal(e.target.value)} />
        </Field>
        <Field
          label="Premiums until (optional)"
          htmlFor="ins-last"
          hint={lastPremium ? "No premiums after this date. The cover can go on longer." : "The last premium, for a set paying term. Leave empty if it keeps renewing."}
        >
          <TextInput id="ins-last" type="date" value={lastPremium} onChange={(e) => setLastPremium(e.target.value)} />
        </Field>
      </div>
      <Field label="Premium paid from">
        <AccountPicker accounts={accounts} value={accountId} onChange={setAccountId} />
      </Field>
      {(choices.length > 0 || linked) && num(premium) > 0 && (
        <Field
          label="Recurring payment"
          htmlFor="ins-bill"
          hint={
            billChoice === "new"
              ? "A new recurring payment is made for this premium."
              : linked && chosenBill && linked.id !== chosenBill.id
                ? `"${linked.name}" is folded into it, so the premium is counted once.`
                : "The premium is counted through this payment, renamed after the policy."
          }
        >
          <Select id="ins-bill" value={billChoice} onChange={(e) => setPicked(e.target.value)}>
            {choices.map((b) => (
              <option key={b.id} value={b.id}>
                {billLabel(b)}
              </option>
            ))}
            {!linked && <option value="new">A new one for this policy</option>}
          </Select>
        </Field>
      )}
      <Field label="Who's covered (optional)" htmlFor="ins-members">
        <TextInput id="ins-members" value={members} onChange={(e) => setMembers(e.target.value)} placeholder="Self, spouse, 2 kids" />
      </Field>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={item ? remove : undefined} />
    </div>
  );
}

// ─── Goal ─────────────────────────────────────────

export function GoalForm({ open, onClose, item }: { open: boolean; onClose: () => void; item: Goal | null }) {
  return (
    <Sheet open={open} onClose={onClose} title={item ? "Edit goal" : "Add goal"}>
      {open && <GoalBody item={item} onDone={onClose} />}
    </Sheet>
  );
}

function GoalBody({ item, onDone }: { item: Goal | null; onDone: () => void }) {
  const [name, setName] = useState(item?.name ?? "");
  const [emoji, setEmoji] = useState(item?.emoji ?? "🎯");
  const [target, setTarget] = useState(str(item?.targetAmount));
  const [saved, setSaved] = useState(str(item?.currentAmount));
  const [date, setDate] = useState(item?.targetDate ?? "");
  const { saving, error, setError, run } = useSubmit(onDone);

  const save = () => {
    const v = { target: num(target), saved: num(saved) };
    if (!name.trim()) return setError("Give the goal a name.");
    if (!Number.isFinite(v.target) || v.target <= 0) return setError("Enter the target amount.");
    if (!Number.isFinite(v.saved)) return setError("Saved so far must be a number.");
    void run(() =>
      saveGoal(
        { name: name.trim(), emoji: emoji.trim() || "🎯", targetAmount: v.target, currentAmount: v.saved, targetDate: date || undefined },
        item,
      ),
    );
  };

  const remove = () => {
    if (!item || !window.confirm(`Delete the goal ${item.name}?`)) return;
    void run(() => deleteGoal(item), "Couldn't delete. Try again.");
  };

  return (
    <div>
      <div className="grid grid-cols-[72px_1fr] gap-x-3">
        <Field label="Icon" htmlFor="goal-emoji">
          <TextInput id="goal-emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={4} className="text-center text-lg" />
        </Field>
        <Field label="Goal" htmlFor="goal-name">
          <TextInput id="goal-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Emergency fund" />
        </Field>
      </div>
      <div className="grid gap-x-3 sm:grid-cols-2">
        <Field label="Target" htmlFor="goal-target">
          <MoneyInput id="goal-target" value={target} onChange={setTarget} placeholder="3,00,000" />
        </Field>
        <Field label="Saved so far" htmlFor="goal-saved">
          <MoneyInput id="goal-saved" value={saved} onChange={setSaved} placeholder="0" />
        </Field>
        <Field label="Target date (optional)" htmlFor="goal-date">
          <TextInput id="goal-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <FormFooter onSave={save} saving={saving} onDelete={item ? remove : undefined} />
    </div>
  );
}
