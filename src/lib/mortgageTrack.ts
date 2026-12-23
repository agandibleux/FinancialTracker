import { FREQ, insurancePerPayment, periodRate, piPayment, regularPayment, type Freq, type MortgageInputs } from './mortgage';

const DAY = 86400000, YEAR = 365.2425 * DAY;
export const parseDay = (s: string): Date | null => { if (!s) return null; const d = new Date(`${s}T00:00:00`); return Number.isNaN(d.getTime()) ? null : d; };
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const clampDay = (y: number, m: number, d: number) => new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()));

/** Payment dates after `from` and up to `to` (inclusive), following the schedule through `anchor`. */
export function paymentDates(anchor: Date, freq: Freq, from: Date, to: Date): Date[] {
  const out: Date[] = [], ppy = FREQ[freq].ppy;
  if (ppy === 52 || ppy === 26) {
    const step = ppy === 52 ? 7 : 14;
    let k = Math.floor((from.getTime() - anchor.getTime()) / (step * DAY)) - 1;
    for (; ; k++) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + k * step);
      if (d > to) break;
      if (d > from) out.push(d);
    }
    return out;
  }
  const lo = anchor.getDate() <= 15 ? anchor.getDate() : anchor.getDate() - 15, days = ppy === 24 ? [lo, lo + 15] : [anchor.getDate()];
  const start = from.getFullYear() * 12 + from.getMonth() - 1, end = to.getFullYear() * 12 + to.getMonth() + 1;
  for (let mi = start; mi <= end; mi++) for (const day of days) {
    const d = clampDay(Math.floor(mi / 12), mi % 12, day);
    if (d > from && d <= to) out.push(d);
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}

export interface TrackRow { date: string; kind: 'payment' | 'prepay' | 'adjust'; rate: number; payment: number; interest: number; principal: number; extra: number; balance: number; /** statement correction (+/−) */ adjust?: number; /** what the contract asks for this period */ required?: number; /** money paid above that: all of it goes to principal */ above?: number; /** the payment had to go up to cover a higher interest charge */ raised?: boolean }
export interface Track {
  active: boolean; rows: TrackRow[]; startBalance: number; balance: number; rate: number; payment: number; amortLeft: number;
  insurancePaid: number; interestPaid: number; principalPaid: number; prepaid: number; /** paid above the required payment, all principal */ abovePaid: number; paymentsMade: number; adjusted: number;
  next: { date: string; payment: number; interest: number; principal: number; above: number } | null; belowInterest: boolean;
}

/** Rolls the balance on `balanceDate` forward to `today`: each payment pays that period's interest first, the rest is principal. */
export function track(m: MortgageInputs, today = new Date()): Track {
  const d0 = parseDay(m.balanceDate), anchor = parseDay(m.nextPayment);
  const empty: Track = { active: false, rows: [], startBalance: m.balance, balance: m.balance, rate: m.ratePct, payment: piPayment(m), amortLeft: m.amortYears, insurancePaid: 0, interestPaid: 0, principalPaid: 0, prepaid: 0, abovePaid: 0, paymentsMade: 0, adjusted: 0, next: null, belowInterest: false };
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (!d0 || !anchor || m.balance <= 0 || d0 > end) return empty;

  const ppy = FREQ[m.freq].ppy;
  const changes = [...m.rateChanges].filter(c => parseDay(c.date)).sort((a, b) => a.date.localeCompare(b.date));
  const rateAt = (d: Date) => { let r = m.ratePct; for (const c of changes) if (parseDay(c.date)! <= d) r = c.ratePct; return r; };
  const insPer = insurancePerPayment(m);
  let payment = piPayment(m);

  type Ev = { t: number; kind: 'payment' | 'prepay' | 'paychange' | 'checkpoint'; amount: number; date: Date };
  const valid = (date: string) => { const d = parseDay(date); return d && d > d0 && d <= end ? d : null; };
  const evs: Ev[] = [
    ...paymentDates(anchor, m.freq, d0, end).map(d => ({ t: d.getTime(), kind: 'payment' as const, amount: 0, date: d })),
    ...m.prepayments.filter(p => valid(p.date) && p.amount > 0).map(p => ({ t: parseDay(p.date)!.getTime() + 1, kind: 'prepay' as const, amount: p.amount, date: parseDay(p.date)! })),
    ...(m.checkpoints ?? []).filter(c => valid(c.date) && c.balance >= 0).map(c => ({ t: parseDay(c.date)!.getTime() + 2, kind: 'checkpoint' as const, amount: c.balance, date: parseDay(c.date)! })),
    ...(m.paymentChanges ?? []).filter(c => valid(c.date) && c.amount > 0).map(c => ({ t: parseDay(c.date)!.getTime() - 1, kind: 'paychange' as const, amount: c.amount, date: parseDay(c.date)! })),
  ].sort((a, b) => a.t - b.t);

  // Interest accrues by the day inside each payment period: a statement dated mid-period, or a prepayment, only owes the days it was outstanding.
  const pdates = evs.filter(e => e.kind === 'payment').map(e => e.date);
  const prevSched = paymentDates(anchor, m.freq, new Date(d0.getTime() - 45 * DAY), d0).pop() ?? new Date(d0.getTime() - (YEAR / ppy));
  const days = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / DAY));
  let pi = 0, segStart = d0, accr = 0;
  const accrue = (to: Date, balNow: number) => {
    const next = pdates[pi]; if (!next) return;
    const prevB = pi === 0 ? prevSched : pdates[pi - 1], full = Math.max(1, days(prevB, next));
    accr += balNow * periodRate(rateAt(to), m.variable, ppy) * Math.min(1, days(segStart, to) / full);
    segStart = to;
  };
  let required = regularPayment(m.balance, rateAt(d0), m.variable, m.amortYears, m.freq), abovePaid = 0;
  const amortLeftAt = (d: Date) => Math.max(1 / 12, m.amortYears - (d.getTime() - d0.getTime()) / YEAR);
  let bal = m.balance, lastRate = rateAt(d0), interestPaid = 0, principalPaid = 0, prepaid = 0, made = 0, below = false, adjusted = 0;
  const rows: TrackRow[] = [];
  for (const e of evs) {
    if (e.kind === 'paychange') { payment = Math.max(0, e.amount - insPer); continue; }
    if (e.kind === 'checkpoint') {
      accrue(e.date, bal);
      const diff = e.amount - bal; adjusted += diff; bal = e.amount;
      rows.push({ date: isoDay(e.date), kind: 'adjust', rate: lastRate, payment: 0, interest: 0, principal: 0, extra: 0, balance: bal, adjust: diff });
      continue;
    }
    if (bal <= 0.005) break;
    if (e.kind === 'prepay') {
      accrue(e.date, bal);
      const amt = Math.min(bal, e.amount); bal -= amt; prepaid += amt;
      rows.push({ date: isoDay(e.date), kind: 'prepay', rate: lastRate, payment: 0, interest: 0, principal: 0, extra: amt, balance: bal });
      continue;
    }
    const r = rateAt(e.date);
    // the contract payment is worked out from balance, rate and time left; it is re-set only when the rate moves
    if (r !== lastRate) { required = regularPayment(bal, r, m.variable, amortLeftAt(e.date), m.freq); if (m.paymentFollowsRate) payment = required; }
    lastRate = r;
    accrue(e.date, bal);
    const interest = accr;
    accr = 0; pi++;
    // a higher rate takes more of what you pay; if the payment cannot even cover the interest, it goes up
    let raised = false;
    if (payment < interest - 0.005) { payment = Math.max(required, interest); raised = true; below = true; }
    const due = bal + interest, pay = Math.min(due, payment);
    const above = payment > required ? Math.max(0, pay - Math.max(required, interest)) : 0;
    bal = due - pay; interestPaid += interest; principalPaid += pay - interest; abovePaid += above; made++;
    rows.push({ date: isoDay(e.date), kind: 'payment', rate: r, payment: pay, interest, principal: pay - interest, extra: 0, balance: bal, required, above, raised });
  }
  const rate = rateAt(end);
  const nextDate = paymentDates(anchor, m.freq, end, new Date(end.getTime() + 40 * DAY))[0];
  const nInt = bal * periodRate(rate, m.variable, ppy);
  const nReq = rate !== lastRate ? regularPayment(bal, rate, m.variable, amortLeftAt(end), m.freq) : required;
  if (payment < nInt - 0.005) { payment = Math.max(nReq, nInt); below = true; }
  const nPay = Math.min(bal + nInt, payment), nAbove = payment > nReq ? Math.max(0, nPay - Math.max(nReq, nInt)) : 0;
  return {
    active: true, rows, startBalance: m.balance, balance: Math.max(0, bal), rate, payment, amortLeft: Math.max(0, m.amortYears - (end.getTime() - d0.getTime()) / YEAR),
    insurancePaid: Math.max(0, (m.insurancePerMonth || 0) * ((end.getTime() - d0.getTime()) / YEAR) * 12), interestPaid, principalPaid, prepaid, abovePaid, paymentsMade: made, adjusted,
    next: nextDate && bal > 0.005 ? { date: isoDay(nextDate), payment: nPay, interest: nInt, principal: nPay - nInt, above: nAbove } : null, belowInterest: below,
  };
}

/**
 * A new payment typed while tracking applies from today: the payments already made, and so the balance and the interest
 * on it, stay as they were. An amount of 0 takes today's change back.
 */
export function payFromToday(m: MortgageInputs, amount: number, today = new Date()): Partial<MortgageInputs> {
  const date = isoDay(today);
  if (!track(m, today).active || m.balanceDate >= date) return { payment: amount };
  const others = m.paymentChanges.filter(p => p.date !== date);
  return { paymentChanges: amount > 0 ? [...others, { date, amount }].sort((a, b) => a.date.localeCompare(b.date)) : others };
}

/**
 * Repairs a history where a later, different payment was typed over the starting one: `before` is what was paid from the
 * start, and the amount now stored as the starting payment applies from `from`. Null when there is nothing to repair.
 */
export function repairPayment(m: MortgageInputs, before: number, from: string, today = new Date()): Partial<MortgageInputs> | null {
  if (!(before > 0) || !(m.payment > 0) || Math.abs(before - m.payment) < 0.005 || !parseDay(from) || from <= m.balanceDate || from > isoDay(today)) return null;
  const others = m.paymentChanges.filter(p => p.date !== from);
  return { payment: before, paymentChanges: [...others, { date: from, amount: m.payment }].sort((a, b) => a.date.localeCompare(b.date)) };
}

/** A payment change you logged for a later date: what-ifs already treat it as your payment. */
export const decidedPayment = (m: MortgageInputs, today = new Date()) =>
  m.paymentChanges.filter(p => p.date > isoDay(today) && p.amount > 0).sort((a, b) => a.date.localeCompare(b.date)).pop() ?? null;

/** The inputs every projection should use: today's rolled-forward balance, rate, payment and time left. */
export function effectiveInputs(m: MortgageInputs, today = new Date()): MortgageInputs {
  const t = track(m, today);
  if (!t.active) return m;
  const elapsed = (today.getTime() - (parseDay(m.balanceDate)?.getTime() ?? today.getTime())) / YEAR;
  return { ...m, balance: t.balance, ratePct: t.rate, amortYears: t.amortLeft, payment: t.payment + insurancePerPayment(m), termYears: Math.max(0.01, m.termYears - elapsed), renewalPct: m.renewalPct === m.ratePct ? t.rate : m.renewalPct };
}
