/** Canadian-style mortgage maths: fixed rates compound semi-annually, variable monthly; payments by frequency; renewal after the term. */
export type Freq = 'monthly' | 'semi-monthly' | 'biweekly' | 'acc-biweekly' | 'weekly' | 'acc-weekly';
export const FREQ: Record<Freq, { label: string; ppy: number; accel: number }> = {
  monthly: { label: 'Monthly', ppy: 12, accel: 0 },
  'semi-monthly': { label: 'Semi-monthly (24)', ppy: 24, accel: 0 },
  biweekly: { label: 'Bi-weekly (26)', ppy: 26, accel: 0 },
  'acc-biweekly': { label: 'Accelerated bi-weekly', ppy: 26, accel: 2 },
  weekly: { label: 'Weekly (52)', ppy: 52, accel: 0 },
  'acc-weekly': { label: 'Accelerated weekly', ppy: 52, accel: 4 },
};

export interface MortgageInputs {
  balance: number; ratePct: number; variable: boolean; amortYears: number; termYears: number; renewalPct: number;
  freq: Freq; payment: number; originalPrincipal: number; privilegePct: number; budget: number; investReturn: number;
  /** yyyy-mm-dd; when set it replaces "years left in term" */ renewalDate: string;
  /** lump sums you expect per year (bonus, refund); 0 = use budget x 12 */ lumpPerYear: number;
  penalty: 'unknown' | '3m' | 'ird';
  registeredRoom: number; taxRate: number; risk: 'low' | 'medium' | 'high';
  debts: { name: string; balance: number; rate: number }[];
  /** tracking: the date `balance` was true (yyyy-mm-dd). Empty = no tracking, balance is "today". */ balanceDate: string;
  /** date of your next (or any) payment; the schedule follows from it */ nextPayment: string;
  /** variable-rate changes since the balance date; `ratePct` is the rate on the balance date */ rateChanges: { date: string; ratePct: number }[];
  /** extra payments you actually made since the balance date */ prepayments: { date: string; amount: number }[];
  /** true if your lender re-sets the payment when the rate changes */ paymentFollowsRate: boolean;
  /** the regular payment became `amount` on `date` */ paymentChanges: { date: string; amount: number }[];
  /** balance on a lender statement: tracking is matched to it from that date, history is kept */ checkpoints: { date: string; balance: number }[];
  /** mortgage insurance premium inside your monthly payment: it is not interest or principal */ insurancePerMonth: number;
}
export const MORTGAGE_DEFAULTS: MortgageInputs = {
  balance: 0, ratePct: 4.5, variable: false, amortYears: 25, termYears: 5, renewalPct: 4.5,
  freq: 'monthly', payment: 0, originalPrincipal: 0, privilegePct: 15, budget: 500, investReturn: 6,
  renewalDate: '', lumpPerYear: 0, penalty: 'unknown', registeredRoom: 0, taxRate: 35, risk: 'medium', debts: [],
  balanceDate: '', nextPayment: '', rateChanges: [], prepayments: [], paymentFollowsRate: false, paymentChanges: [], checkpoints: [], insurancePerMonth: 0,
};

/** Years until the term ends: from the renewal date when given, else the number typed in. */
export function termLeft(m: MortgageInputs, now = new Date()): number {
  const d = new Date(`${m.renewalDate}T00:00:00`);
  if (m.renewalDate && !Number.isNaN(d.getTime()) && d > now) return (d.getTime() - now.getTime()) / (365.2425 * 24 * 3600 * 1000);
  return m.termYears;
}
export function loanOf(m: MortgageInputs, now = new Date()): Loan {
  const termYears = Math.min(termLeft(m, now), m.amortYears);
  const futureRates = (m.rateChanges ?? [])
    .map(c => ({ afterYears: (new Date(`${c.date}T00:00:00`).getTime() - now.getTime()) / (365.2425 * 86400000), ratePct: c.ratePct }))
    .filter(c => Number.isFinite(c.afterYears) && c.afterYears > 0 && c.afterYears < termYears)
    .sort((a, b) => a.afterYears - b.afterYears);
  return { balance: m.balance, ratePct: m.ratePct, variable: m.variable, amortYears: m.amortYears, termYears, renewalPct: m.renewalPct, futureRates, followsRate: m.paymentFollowsRate };
}

/** Investment return you can count on after tax: tax-free while registered room lasts, taxed (about half as capital gains) beyond it. */
export function effectiveReturn(m: MortgageInputs): number {
  const yearly = m.budget * 12;
  if (yearly <= 0) return m.investReturn;
  const free = Math.min(1, m.registeredRoom / yearly);
  return m.investReturn * (free + (1 - free) * (1 - (m.taxRate / 100) * 0.5));
}
const KEY = 'planner-mortgage';
/** Newest copy first (the synced one the page keeps), then the older device-only copy. */
export function loadMortgage(): MortgageInputs {
  for (const k of ['kv-local:mortgage', KEY]) {
    try { const raw = localStorage.getItem(k); if (raw) return { ...MORTGAGE_DEFAULTS, ...JSON.parse(raw) }; } catch { /* try the next one */ }
  }
  return MORTGAGE_DEFAULTS;
}

const ear = (ratePct: number, variable: boolean) => (variable ? Math.pow(1 + ratePct / 1200, 12) - 1 : Math.pow(1 + ratePct / 200, 2) - 1);
export const periodRate = (ratePct: number, variable: boolean, ppy: number) => Math.pow(1 + ear(ratePct, variable), 1 / ppy) - 1;
const pmtFn = (i: number, n: number, pv: number) => (n <= 0 ? pv : i === 0 ? pv / n : (pv * i) / (1 - Math.pow(1 + i, -n)));

/** Contractual payment for `freq` that clears `balance` in `amortYears`. Accelerated = monthly payment ÷ 2 (or 4). */
export function regularPayment(balance: number, ratePct: number, variable: boolean, amortYears: number, freq: Freq): number {
  const f = FREQ[freq];
  if (f.accel) return pmtFn(periodRate(ratePct, variable, 12), Math.round(amortYears * 12), balance) / f.accel;
  return pmtFn(periodRate(ratePct, variable, f.ppy), Math.round(amortYears * f.ppy), balance);
}
/** What a payment of this frequency is worth per month, so frequencies can be compared. */
export const monthlyEquivalent = (payment: number, freq: Freq) => { const f = FREQ[freq]; return f.accel ? payment * f.accel : (payment * f.ppy) / 12; };
export const paymentFor = (monthlyEq: number, freq: Freq) => { const f = FREQ[freq]; return f.accel ? monthlyEq / f.accel : (monthlyEq * 12) / f.ppy; };

/** Insurance inside each payment, in the payment's own frequency. */
export const insurancePerPayment = (m: Pick<MortgageInputs, 'insurancePerMonth' | 'freq'>) => (m.insurancePerMonth > 0 ? paymentFor(m.insurancePerMonth, m.freq) : 0);
/** The part of what you pay that goes to the mortgage itself (interest + principal): your payment minus the insurance that is inside it. */
export const piPayment = (m: MortgageInputs) => (m.payment > 0 ? Math.max(0, m.payment - insurancePerPayment(m)) : regularPayment(m.balance, m.ratePct, m.variable, m.amortYears, m.freq));

export interface Loan {
  balance: number; ratePct: number; variable: boolean; amortYears: number; termYears: number; renewalPct: number;
  /** planned variable-rate moves: `afterYears` from now, before the term ends */ futureRates?: { afterYears: number; ratePct: number }[];
  /** the payment is re-set whenever the rate moves */ followsRate?: boolean;
}
export interface Result {
  periods: number; years: number; interest: number; paid: number; payment: number; finalPayment: number;
  yearly: number[]; never: boolean; lumpsPaid: number;
  /** per year: interest paid, and principal repaid (lump sums included) */ yearlyInterest: number[]; yearlyPrincipal: number[];
}
export interface Plan { freq: Freq; payment: number; extraPerPeriod?: number; lumpAnnual?: number; lumpCap?: number }

/** Runs the loan period by period. Payments stay the same at renewal unless the new rate needs more. */
export function simulate(loan: Loan, plan: Plan, maxYears = 60): Result {
  const f = FREQ[plan.freq], ppy = f.ppy, maxP = maxYears * ppy, termP = Math.round(loan.termYears * ppy);
  let bal = loan.balance, rate = loan.ratePct, i = periodRate(rate, loan.variable, ppy), pay = plan.payment, fi = 0;
  const fut = loan.futureRates ?? [];
  let interest = 0, paid = 0, lumps = 0, p = 0;
  const yearly = [bal];
  const yInt: number[] = [], yPrin: number[] = [];
  let yi = 0, yp = 0;
  const extra = plan.extraPerPeriod ?? 0, lumpCap = plan.lumpCap ?? Infinity;
  while (bal > 0.005 && p < maxP) {
    p++;
    while (fi < fut.length && fut[fi].afterYears <= (p - 1) / ppy + 1e-9) {
      rate = fut[fi].ratePct; i = periodRate(rate, loan.variable, ppy); fi++;
      if (loan.followsRate) pay = regularPayment(bal, rate, loan.variable, Math.max(1 / 12, loan.amortYears - (p - 1) / ppy), plan.freq);
      else if (pay < bal * i - 0.005) pay = regularPayment(bal, rate, loan.variable, Math.max(1 / 12, loan.amortYears - (p - 1) / ppy), plan.freq); // the payment cannot cover the new interest, so it goes up
    }
    if (p === termP + 1 && loan.renewalPct !== loan.ratePct) {
      rate = loan.renewalPct; i = periodRate(rate, loan.variable, ppy);
      const left = Math.max(1 / 12, loan.amortYears - loan.termYears);
      pay = Math.max(pay, regularPayment(bal, rate, loan.variable, left, plan.freq));
    }
    const due = bal * (1 + i), pd = Math.min(due, pay + extra);
    interest += bal * i; paid += pd; yi += bal * i; yp += pd - bal * i; bal = due - pd;
    if (p % ppy === 0) {
      if (plan.lumpAnnual && bal > 0.005) { const l = Math.min(bal, plan.lumpAnnual, lumpCap); bal -= l; paid += l; lumps += l; yp += l; }
      yearly.push(Math.max(0, bal)); yInt.push(yi); yPrin.push(yp); yi = 0; yp = 0;
    }
  }
  if (p % ppy !== 0) { yearly.push(0); yInt.push(yi); yPrin.push(yp); }
  return { periods: p, years: p / ppy, interest, paid, payment: plan.payment, finalPayment: pay, yearly, never: bal > 0.005, lumpsPaid: lumps, yearlyInterest: yInt, yearlyPrincipal: yPrin };
}

export interface Strategy {
  id: string; name: string; how: string; freq: Freq; payment: number; extraPerYear: number; prepayPerYear: number;
  years: number; interest: number; interestSaved: number; yearsSaved: number;
  withinBudget: boolean; withinPrivilege: boolean; res: Result;
}
export interface Analysis {
  /** what the contract requires per payment, and the payoff if you paid only that */ requiredPayment: number; original: Result;
  /** you already pay more than the contract requires */ ahead: boolean; extraNow: number;
  /** the payoff if today's rate and payment never changed: the figure a bank statement shows */ atToday: Result;
  base: Result; basePayment: number; baseMonthlyEq: number; list: Strategy[]; best: Strategy | null; cap: number }

export function analyse(m: MortgageInputs): Analysis | null {
  if (m.balance <= 0 || m.amortYears <= 0) return null;
  const loan = loanOf(m);
  const basePay = piPayment(m);
  const monthlyEq = monthlyEquivalent(basePay, m.freq);
  const base = simulate(loan, { freq: m.freq, payment: basePay });
  const atToday = simulate({ ...loan, renewalPct: loan.ratePct, futureRates: [] }, { freq: m.freq, payment: basePay });
  const requiredPayment = regularPayment(m.balance, m.ratePct, m.variable, m.amortYears, m.freq);
  const ahead = basePay > requiredPayment * 1.003;
  const original = ahead ? simulate(loan, { freq: m.freq, payment: requiredPayment }) : base;
  const cap = ((m.originalPrincipal > 0 ? m.originalPrincipal : m.balance) * m.privilegePct) / 100;
  const yearBudget = m.budget * 12;
  const annualBase = monthlyEq * 12;

  const mk = (id: string, name: string, how: string, plan: Plan, prepay: number, extraPerYear: number): Strategy => {
    const res = simulate(loan, plan);
    return {
      id, name, how, freq: plan.freq, payment: plan.payment + (plan.extraPerPeriod ?? 0), extraPerYear, prepayPerYear: prepay, res,
      years: res.years, interest: res.interest, interestSaved: base.interest - res.interest, yearsSaved: base.years - res.years,
      withinBudget: extraPerYear <= yearBudget + 1, withinPrivilege: prepay <= cap + 1,
    };
  };
  const ppy = FREQ[m.freq].ppy;
  const list: Strategy[] = [];
  if (!FREQ[m.freq].accel) {
    const accPay = paymentFor(monthlyEq, 'acc-biweekly'), accOut = accPay * 26 - annualBase;
    list.push(mk('accel', 'Switch to accelerated bi-weekly', `Pay ${fmt(accPay)} every 2 weeks (26 payments). That is one extra monthly payment a year, with no lump sum.`,
      { freq: 'acc-biweekly', payment: accPay }, 0, Math.max(0, accOut)));
    list.push(mk('accel-extra', 'Accelerated bi-weekly + extra', `Accelerated bi-weekly, with the rest of your budget added to each payment.`,
      { freq: 'acc-biweekly', payment: accPay, extraPerPeriod: Math.max(0, yearBudget - accOut) / 26 }, Math.max(0, yearBudget - accOut), Math.max(accOut, yearBudget)));
  }
  list.push(mk('extra', 'Add extra to every payment', `Add ${fmt((yearBudget) / ppy)} to each ${FREQ[m.freq].label.toLowerCase()} payment (${fmt(m.budget)} a month).`,
    { freq: m.freq, payment: basePay, extraPerPeriod: yearBudget / ppy }, yearBudget, yearBudget));
  const lumpWanted = m.lumpPerYear > 0 ? m.lumpPerYear : yearBudget;
  list.push(mk('lump', 'One lump sum a year', `Pay ${fmt(Math.min(lumpWanted, cap))} once a year (e.g. with a bonus or tax refund), up to your prepayment limit.`,
    { freq: m.freq, payment: basePay, lumpAnnual: lumpWanted, lumpCap: cap }, Math.min(lumpWanted, cap), Math.min(lumpWanted, cap)));
  for (const pct of [10, 20]) {
    const out = annualBase * (pct / 100);
    list.push(mk(`up${pct}`, `Raise payment ${pct}%`, `Ask your lender to increase the regular payment by ${pct}% (${fmt(basePay * (1 + pct / 100))} per payment).`,
      { freq: m.freq, payment: basePay * (1 + pct / 100) }, 0, out));
  }
  const ok = list.filter(s => s.withinBudget && s.withinPrivilege && !s.res.never);
  const best = ok.length ? ok.reduce((a, b) => (b.interestSaved > a.interestSaved ? b : a)) : null;
  return { requiredPayment, atToday, original, ahead, extraNow: Math.max(0, basePay - requiredPayment), base, basePayment: basePay, baseMonthlyEq: monthlyEq, list, best: best && best.interestSaved > 1 ? best : null, cap };
}

const fmt = (n: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(n);

/** Same cash out the door each month: pay the mortgage down faster, or invest the extra. Ending wealth when the original schedule would have finished. */
export function prepayVsInvest(m: MortgageInputs, extraMonthly: number, returnPct: number) {
  const loan = loanOf(m);
  const pay = monthlyEquivalent(piPayment(m), m.freq);
  const base = simulate(loan, { freq: 'monthly', payment: pay });
  const fast = simulate(loan, { freq: 'monthly', payment: pay, extraPerPeriod: extraMonthly });
  const H = base.periods, T = fast.periods;
  const fv = (c: number, ret: number, n: number) => { const r = Math.pow(1 + ret / 100, 1 / 12) - 1; return n <= 0 ? 0 : r === 0 ? c * n : (c * (Math.pow(1 + r, n) - 1)) / r; };
  const at = (ret: number) => ({ prepay: fv(pay + extraMonthly, ret, H - T), invest: fv(extraMonthly, ret, H) });
  const w = at(returnPct);
  let lo = 0, hi = 25, breakeven: number | null = null;
  if (at(0).prepay > at(0).invest && at(25).prepay < at(25).invest) {
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; const x = at(mid); if (x.prepay > x.invest) lo = mid; else hi = mid; }
    breakeven = (lo + hi) / 2;
  }
  return { ...w, months: H, freeMonths: H - T, breakeven, winner: w.prepay >= w.invest ? 'prepay' as const : 'invest' as const };
}

/** Payment and cost if the renewal rate lands above or below your assumption. */
export function renewalStress(m: MortgageInputs, deltas = [-1, 0, 1, 2, 3]) {
  const loan = loanOf(m);
  const pay = piPayment(m);
  const keep = simulate(loan, { freq: m.freq, payment: pay });
  return deltas.map(d => {
    const rate = Math.max(0, m.renewalPct + d);
    const r = simulate({ ...loan, renewalPct: rate }, { freq: m.freq, payment: pay });
    return { rate, payment: r.finalPayment, years: r.years, interest: r.interest, extraInterest: r.interest - keep.interest };
  });
}

export interface SplitInput { avgSaved: number; cashShortfall: number; ratePct: number; returnAfterTax: number; risk: MortgageInputs['risk']; higherDebt: boolean }
export interface Split {
  saved: number; emergency: number; debt: number; mortgage: number; invest: number;
  monthsToFill: number | null; spread: number; mortgageShare: number; lean: 'mortgage' | 'invest' | 'balanced';
}
/** Splits your average monthly savings: emergency fund first, then costly debt, then mortgage vs investing by which pays more. */
export function suggestSplit(i: SplitInput): Split {
  const saved = Math.max(0, i.avgSaved);
  const emergency = i.cashShortfall > 0 ? Math.min(saved * 0.5, i.cashShortfall) : 0;
  let rest = saved - emergency;
  const debt = i.higherDebt ? rest * 0.6 : 0;
  rest -= debt;
  const spread = i.ratePct - i.returnAfterTax;
  let share = spread >= 1.5 ? 0.8 : spread >= 0 ? 0.6 : spread > -1.5 ? 0.4 : 0.2;
  share = Math.min(1, Math.max(0, share + (i.risk === 'low' ? 0.15 : i.risk === 'high' ? -0.15 : 0)));
  const mortgage = rest * share;
  return {
    saved, emergency, debt, mortgage, invest: rest - mortgage,
    monthsToFill: emergency > 0 ? Math.ceil(i.cashShortfall / emergency) : null,
    spread, mortgageShare: share, lean: share >= 0.6 ? 'mortgage' : share <= 0.4 ? 'invest' : 'balanced',
  };
}

/** At which investing return does prepaying stop making sense? Compares equal cash out the door, as ending wealth when the original schedule would have finished. */
export function breakEven(m: MortgageInputs, mode: 'monthly' | 'lump', amount: number, lumpCap = Infinity) {
  const loan = loanOf(m);
  const pay = monthlyEquivalent(piPayment(m), m.freq);
  const base = simulate(loan, { freq: 'monthly', payment: pay });
  const lump = Math.min(amount, lumpCap);
  const fast = simulate(loan, mode === 'monthly' ? { freq: 'monthly', payment: pay, extraPerPeriod: amount } : { freq: 'monthly', payment: pay, lumpAnnual: lump });
  const H = base.periods, T = fast.periods;
  const at = (ret: number) => {
    const r = Math.pow(1 + ret / 100, 1 / 12) - 1;
    let a = 0, b = 0;
    for (let k = 1; k <= H; k++) {
      const yearEnd = k % 12 === 0;
      a *= 1 + r; b *= 1 + r;
      if (k > T) a += pay + (mode === 'monthly' ? amount : 0) + (yearEnd && mode === 'lump' ? lump : 0);
      if (mode === 'monthly') b += amount; else if (yearEnd) b += lump;
    }
    return { prepay: a, invest: b, diff: a - b };
  };
  const curve = Array.from({ length: 25 }, (_, i) => ({ ret: i * 0.5, ...at(i * 0.5) }));
  let be: number | null = null;
  if (at(0).diff > 0 && at(30).diff < 0) { let lo = 0, hi = 30; for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (at(mid).diff > 0) lo = mid; else hi = mid; } be = (lo + hi) / 2; }
  return { curve, breakeven: be, at, years: H / 12, freeYears: T / 12, amount: mode === 'lump' ? lump : amount };
}

/* ---------- your own what-if ---------- */
export interface Combo { extraMonthly: number; lumpYearly: number; lumpNow: number; raisePct: number; accel: boolean }
export const NO_COMBO: Combo = { extraMonthly: 0, lumpYearly: 0, lumpNow: 0, raisePct: 0, accel: false };

/** Runs one combination of extra monthly money, a yearly lump sum, a lump sum today, a bigger payment and accelerated payments. */
export function runCombo(m: MortgageInputs, c: Combo) {
  const loan = loanOf(m);
  const basePay = piPayment(m);
  const monthlyEq = monthlyEquivalent(basePay, m.freq);
  const accel = c.accel && !FREQ[m.freq].accel;
  const freq: Freq = accel ? 'acc-biweekly' : m.freq, ppy = FREQ[freq].ppy;
  const payment = (accel ? paymentFor(monthlyEq, 'acc-biweekly') : basePay) * (1 + c.raisePct / 100);
  const res = simulate({ ...loan, balance: Math.max(0, loan.balance - c.lumpNow) }, { freq, payment, extraPerPeriod: (c.extraMonthly * 12) / ppy, lumpAnnual: c.lumpYearly || undefined });
  const annualBase = monthlyEq * 12;
  const accelOutlay = accel ? paymentFor(monthlyEq, 'acc-biweekly') * 26 - annualBase : 0;
  const raiseOutlay = (accel ? paymentFor(monthlyEq, 'acc-biweekly') * 26 : annualBase) * (c.raisePct / 100);
  const prepayPerYear = c.extraMonthly * 12 + c.lumpYearly;
  const cap = ((m.originalPrincipal > 0 ? m.originalPrincipal : m.balance) * m.privilegePct) / 100;
  return {
    res, payment: payment + (c.extraMonthly * 12) / ppy, freq,
    extraPerYear: c.extraMonthly * 12 + c.lumpYearly + accelOutlay + raiseOutlay,
    prepayPerYear, cap, withinPrivilege: prepayPerYear + c.lumpNow <= cap + 1, firstYearPrepay: prepayPerYear + c.lumpNow,
  };
}

/** Same cash out of your pocket either way: prepay with this combination, or invest the difference. Ending wealth when the unchanged mortgage would have finished. */
export function compareCombo(m: MortgageInputs, c: Combo, returnPct: number) {
  const loan = loanOf(m);
  const pay = monthlyEquivalent(piPayment(m), m.freq);
  const base = simulate(loan, { freq: 'monthly', payment: pay });
  const extra = c.extraMonthly + (c.accel ? pay / 12 : 0) + pay * (c.raisePct / 100);
  const fast = simulate({ ...loan, balance: Math.max(0, loan.balance - c.lumpNow) }, { freq: 'monthly', payment: pay, extraPerPeriod: c.extraMonthly + (c.accel ? pay / 12 : 0) + pay * (c.raisePct / 100), lumpAnnual: c.lumpYearly || undefined });
  const H = base.periods, T = Math.min(fast.periods, H), r = Math.pow(1 + returnPct / 100, 1 / 12) - 1;
  let a = 0, b = c.lumpNow; // prepay path invests nothing until paid off; invest path starts with the lump sum
  for (let k = 1; k <= H; k++) {
    const yearEnd = k % 12 === 0;
    a *= 1 + r; b *= 1 + r;
    if (k > T) a += pay + extra + (yearEnd ? c.lumpYearly : 0);
    b += extra + (yearEnd ? c.lumpYearly : 0);
  }
  return { prepay: a, invest: b, diff: a - b, months: H, freeMonths: H - T };
}
