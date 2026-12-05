import { money } from './calc';
import type { InvestReturns } from './investReturns';
import type { MortgageInputs } from './mortgage';

export interface Advice { tone: 'ok' | 'warn' | 'info'; title: string; text: string }

export interface AdviceCtx {
  m: MortgageInputs; ret: InvestReturns; assumedReturn: number;
  /** ending wealth difference (prepay − invest) of the simulated plan at each return, null when unknown */
  diffs: { ytd: number | null; avg: number | null; assumed: number };
  sim: { interestSaved: number; yearsSaved: number; extraPerYear: number; withinPrivilege: boolean; firstYearPrepay: number; cap: number; any: boolean };
  cash: { state: string; monthsCovered: number; targetMonths: number };
  worseDebts: string[]; termLeftYears: number;
}

/** Plain-language recommendations from the simulated plan and your own investing record. */
export function recommend(c: AdviceCtx): Advice[] {
  const out: Advice[] = [];
  const rate = c.m.ratePct, yrs = (y: number) => `${Math.floor(y)} yr${Math.floor(y) === 1 ? '' : 's'} ${Math.round((y % 1) * 12)} mo`;
  if (c.cash.state === 'under') out.push({ tone: 'warn', title: 'Emergency fund first', text: `Your savings cover ${c.cash.monthsCovered.toFixed(1)} months of costs, your target is ${c.cash.targetMonths}. Money in the mortgage is hard to get back, so fill the fund before prepaying.` });
  if (c.worseDebts.length) out.push({ tone: 'warn', title: 'Pay costlier debt first', text: `${c.worseDebts.join(', ')} cost more than your ${rate.toFixed(2)}% mortgage. Every dollar there earns more than prepaying.` });

  // the main verdict, judged on your real average when we have one
  const basis = c.diffs.avg !== null ? { d: c.diffs.avg, label: `your average return of ${c.ret.avg!.toFixed(2)}% (${c.ret.fullYears} yr${c.ret.fullYears === 1 ? '' : 's'})` } : { d: c.diffs.assumed, label: `your assumed return of ${c.assumedReturn.toFixed(2)}%` };
  if (c.sim.any) {
    if (basis.d >= 0) out.push({ tone: 'ok', title: 'Your plan makes sense', text: `At ${basis.label}, prepaying finishes ${money(basis.d, 0)} ahead of investing the same money. It saves ${money(c.sim.interestSaved, 0)} of interest and gets you free ${yrs(c.sim.yearsSaved)} sooner, for ${money(c.sim.extraPerYear / 12, 0)} more a month.` });
    else out.push({ tone: 'info', title: 'Investing has been the better home', text: `At ${basis.label}, investing the same money ends ${money(-basis.d, 0)} ahead of prepaying. Your plan still saves ${money(c.sim.interestSaved, 0)} of interest, but that is less than investing would have made. A split (half and half) keeps most of both.` });
  } else out.push({ tone: 'info', title: 'Try an amount', text: 'Move a slider above to see what extra payments or a lump sum would do against your own investing results.' });

  if (c.ret.ytd !== null && c.ret.ytdYear) {
    if (c.ret.ytd > rate) out.push({ tone: 'info', title: `${c.ret.ytdYear} is running ahead of your mortgage`, text: `Investments are at ${c.ret.ytd.toFixed(2)}% so far, above your ${rate.toFixed(2)}% mortgage rate. One year is noisy; judge by the average, and remember a mortgage return is guaranteed.` });
    else out.push({ tone: 'info', title: `${c.ret.ytdYear} is behind your mortgage rate`, text: `Investments are at ${c.ret.ytd.toFixed(2)}% so far against ${rate.toFixed(2)}% saved by prepaying. A guaranteed ${rate.toFixed(2)}% is looking good this year.` });
  }
  const beat = c.ret.years.filter(y => !y.partial && y.returnPct > rate).length, tot = c.ret.years.filter(y => !y.partial).length;
  if (tot >= 2) out.push({ tone: 'info', title: `Investing beat ${rate.toFixed(2)}% in ${beat} of ${tot} years`, text: `Best year ${c.ret.best?.toFixed(1)}%, worst ${c.ret.worst?.toFixed(1)}%. The mortgage has no bad years; investing does.${c.m.risk === 'low' ? ' You said you prefer certainty, which favours prepaying.' : ''}` });

  if (c.m.registeredRoom > 0 && (c.ret.avg ?? c.assumedReturn) >= rate - 1) out.push({ tone: 'info', title: 'Use tax-free room as well', text: `You have ${money(c.m.registeredRoom, 0)} of TFSA/RRSP/FHSA room. Growth there is not taxed, which makes investing look better than the mortgage for that part.` });
  if (!c.sim.withinPrivilege) out.push({ tone: 'warn', title: 'Above your prepayment limit', text: `This plan prepays ${money(c.sim.firstYearPrepay, 0)} in the first year; your limit is ${money(c.sim.cap, 0)}. The excess can trigger a penalty. Spread it over two years or wait until renewal.` });
  if (c.termLeftYears <= 1.5 && c.termLeftYears > 0) out.push({ tone: 'info', title: 'Renewal is close', text: 'Large lump sums are usually penalty-free at renewal. Waiting for it can be cheaper than breaking your limit now.' });
  if (c.m.variable) out.push({ tone: 'info', title: 'Your rate can move', text: 'On a variable rate, prepaying is worth more if rates rise and less if they fall. Log planned changes in Track to see the effect.' });
  return out;
}
