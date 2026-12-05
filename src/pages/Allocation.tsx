import { useEffect, useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Copy, Info, Sparkles, Target } from 'lucide-react';
import { useAccounts, useMonth, useMonths, usePeople, useRooms, useSave, useSettings } from '../api';
import { MONTHS, money, sum } from '../lib/calc';
import { emergencyStatus } from '../lib/emergency';
import { EmergencyFund } from '../components/EmergencyFund';
import InvestSuggestions from '../components/InvestSuggestions';
import { allocate, planRoom, splitToAccounts, type RoomRowOut } from '../lib/allocation';
import { ACCOUNT_META, REGISTERED, isInvested, type AccountType, type Room } from '../lib/types';
import { Badge, COLORS, Card, ChartTooltip, CountUp, EmptyState, HeroRing, MoneyInput, MonthNav, PageHeader, btnCls, btnGhost } from '../components/ui';

/** Fill order when savings can't cover everything: closest-to-home goal first, then tax-free, then tax-deferred. */
const PRIORITY: AccountType[] = ['FHSA', 'TFSA', 'RRSP'];
const k = (pid: number, t: AccountType) => `${pid}|${t}`;

export default function Allocation() {
  const months = useMonths().data ?? [];
  const accounts = useAccounts().data ?? [];
  const rooms = useRooms().data ?? [];
  const people = usePeople().data ?? [];
  const settings = useSettings().data;
  const saveRooms = useSave<Room[]>('PUT', '/api/rooms');

  const now = new Date();
  const thisYear = now.getFullYear();
  const [year, setYear] = useState(thisYear);
  const isThis = year === thisYear;
  const [tab, setTab] = useState<'year' | 'month'>('year');
  const YEARS_AHEAD = 10;
  const yearOptions = Array.from(new Set([thisYear, ...Array.from({ length: YEARS_AHEAD + 1 }, (_, i) => thisYear + i), ...rooms.map(r => r.year).filter(y => y >= thisYear)])).sort((a, b) => a - b);

  /* ---- savings picture: only savings accounts (CASH) above the emergency fund, plus predicted savings ---- */
  const em = emergencyStatus(months, accounts, settings?.emergency_months ?? 3);
  const cash = em.cash, target = em.target;
  const excess = Math.max(0, em.diff);
  const recent = months.filter(m => m.income > 0).slice(-3);
  const avgPredicted = recent.length ? Math.max(0, sum(recent.map(m => m.predicted)) / recent.length) : 0;
  /** predicted savings for the months left in `y`: your entered predictions where they exist, the recent average elsewhere */
  const predictedSavings = (y: number) => {
    const first = y === thisYear ? now.getMonth() + 1 : 1;
    let total = 0;
    for (let mo = first; mo <= 12; mo++) {
      const m = months.find(x => x.year === y && x.month === mo);
      total += m && m.income > 0 ? Math.max(0, m.predicted) : avgPredicted;
    }
    return total;
  };
  const monthsLeft = Math.max(1, 12 - now.getMonth());
  const monthsIn = (y: number) => y === thisYear ? monthsLeft : 12;
  const surplusFor = (y: number) => predictedSavings(y) / monthsIn(y);
  const surplus = surplusFor(year);

  /* ---- room draft for the selected year (edited inline, saved explicitly) ---- */
  const fromDb = (y: number) => {
    const m = new Map<string, { room: number; contributed: number }>();
    for (const r of rooms) if (r.year === y) m.set(k(r.person_id, r.account_type), { room: r.room, contributed: r.contributed });
    return m;
  };
  const [draft, setDraft] = useState<Map<string, { room: number; contributed: number }>>(new Map());
  const [dirty, setDirty] = useState(false);
  const roomsSig = JSON.stringify(rooms);
  useEffect(() => { setDraft(fromDb(year)); setDirty(false); }, [roomsSig, year]); // eslint-disable-line react-hooks/exhaustive-deps
  const edit = (pid: number, t: AccountType, patch: Partial<{ room: number; contributed: number }>) => {
    setDraft(d => { const n = new Map(d); n.set(k(pid, t), { room: 0, contributed: 0, ...n.get(k(pid, t)), ...patch }); return n; });
    setDirty(true);
  };
  const save = () => saveRooms.mutate(people.flatMap(p => REGISTERED.map(t => {
    const v = draft.get(k(p.id, t)) ?? { room: 0, contributed: 0 };
    return { person_id: p.id, account_type: t, year, room: v.room, contributed: v.contributed };
  })));
  const prevYearHasData = rooms.some(r => r.year === year - 1 && r.room > 0);
  const copyFromPrev = () => {
    const prev = fromDb(year - 1);
    setDraft(new Map([...prev].map(([key, v]) => [key, { room: v.room, contributed: 0 }])));
    setDirty(true);
  };

  /* ---- plans (each later year only gets the savings the earlier years' plans leave over) ---- */
  const rowsFor = (y: number, src: Map<string, { room: number; contributed: number }>) =>
    people.flatMap(p => REGISTERED.map(t => ({ key: `${p.name}|${t}`, account: t, room: src.get(k(p.id, t))?.room ?? 0, contributed: src.get(k(p.id, t))?.contributed ?? 0, y })));
  const plan = useMemo(() => {
    let remaining = excess;
    let result = planRoom({ rows: [], monthsLeft, monthlySurplus: 0, excessCash: 0, priority: PRIORITY });
    for (let y = thisYear; y <= year; y++) {
      result = planRoom({ rows: rowsFor(y, y === year ? draft : fromDb(y)), monthsLeft: monthsIn(y), monthlySurplus: surplusFor(y), excessCash: remaining, priority: PRIORITY });
      remaining = Math.max(0, remaining - result.fundedBySavings);
    }
    return result;
  }, [draft, year, rooms, people, months, excess]); // eslint-disable-line react-hooks/exhaustive-deps

  const totalRoom = sum(plan.rows.map(r => r.room));
  const noRoom = totalRoom <= 0;
  const monthsLabel = isThis ? `${monthsLeft} month${monthsLeft > 1 ? 's' : ''} left in ${year}` : `all 12 months of ${year}`;
  const headline = noRoom ? `Add your ${year} room to get a plan`
    : plan.needed <= 0.5 ? 'Every account is maxed'
    : plan.gap <= 0.5 ? 'You can max everything'
    : `${money(plan.gap)} short of maxing out`;

  /* ---- this month's split (unchanged logic) ---- */
  const [ym, setYm] = useState({ year: thisYear, month: now.getMonth() + 1 });
  const roomLeftByType = useMemo(() => {
    const out: Partial<Record<AccountType, number>> = {};
    const cur = fromDb(ym.year);
    for (const t of REGISTERED) out[t] = sum(people.map(p => { const v = cur.get(k(p.id, t)); return v ? Math.max(0, v.room - v.contributed) : 0; }));
    return out;
  }, [rooms, people, ym.year]); // eslint-disable-line react-hooks/exhaustive-deps
  /* a closed month: only what you recorded under "Into investments" (Monthly entry); an open month: all potential savings */
  const detail = useMonth(ym.year, ym.month).data;
  const closed = !!detail?.savings;
  const recorded = (detail?.savings?.investments ?? []).filter(i => i.amount > 0);
  const sel = months.find(m => m.year === ym.year && m.month === ym.month);
  const defaultAmt = Math.max(0, Math.round(sel ? (sel.actual ?? sel.predicted) : avgPredicted));
  const [amount, setAmount] = useState<number | null>(null);
  const amt = amount ?? defaultAmt;
  const roomOf = (pid: number, t: AccountType) => { const v = fromDb(ym.year).get(k(pid, t)); return v ? Math.max(0, v.room - v.contributed) : undefined; };
  const accLabel = (a: (typeof accounts)[number]) => `${a.type} · ${people.find(p => p.id === a.person_id)?.name ?? ''}${a.name && a.name !== a.type ? ` · ${a.name}` : ''}`;
  /* manual % split between several NONREG accounts (kept in this browser) */
  const nonreg = accounts.filter(a => a.type === 'NONREG');
  const [split, setSplitState] = useState<Record<number, number>>(() => { try { return JSON.parse(localStorage.getItem('nonreg-split') ?? '{}'); } catch { return {}; } });
  const setSplit = (v: Record<number, number>) => { setSplitState(v); try { localStorage.setItem('nonreg-split', JSON.stringify(v)); } catch { /* ignore */ } };
  const splitOf = (id: number) => split[id] ?? Math.round((100 / nonreg.length) * 10) / 10;
  const splitSum = sum(nonreg.map(a => splitOf(a.id)));
  const setShare = (id: number, v: number) => {
    const val = Math.max(0, Math.min(100, v));
    const others = nonreg.filter(a => a.id !== id);
    setSplit(Object.fromEntries(nonreg.map(a => [a.id, a.id === id ? val : others.length === 1 ? Math.round((100 - val) * 10) / 10 : splitOf(a.id)])));
  };
  const rec = settings ? allocate({ amount: amt, emergencyTarget: target, cashBalance: cash, ratios: settings.ratios, roomLeft: roomLeftByType }) : null;

  const buyItems = closed ? recorded.flatMap(i => { const a = accounts.find(x => x.id === i.account_id); return a ? [{ account: a, label: accLabel(a), amount: i.amount, roomLeft: REGISTERED.includes(a.type) ? roomOf(a.person_id, a.type) : undefined }] : []; }) : rec ? splitToAccounts(rec.lines.filter(l => l.account !== 'CASH'), accounts, roomOf, Object.fromEntries(nonreg.map(a => [a.id, splitOf(a.id)]))).map(x => ({ account: x.account, label: accLabel(x.account), amount: Math.round(x.amount * 100) / 100, roomLeft: x.roomLeft })) : [];

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Allocation" subtitle="Decide where your savings go: fill your TFSA, RRSP and FHSA room over the year, then split each month's money across your accounts."
        actions={tab === 'year' ? <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">Plan year
          <select className="cursor-pointer rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold normal-case tracking-normal text-slate-900" value={year} onChange={e => setYear(Number(e.target.value))} aria-label="Plan year">
            {yearOptions.map(y => <option key={y} value={y}>{y === thisYear ? `This year · ${y}` : y === thisYear + 1 ? `Next year · ${y}` : y}</option>)}
          </select></label>
          : <MonthNav year={ym.year} month={ym.month} onChange={(y, m) => { setYm({ year: y, month: m }); setAmount(null); }} />} />

      {/* two jobs, two views */}
      <div className="grid gap-3 sm:grid-cols-2">
        {([
          ['year', Target, 'Year plan', 'How do I max out my contribution room by December?', noRoom ? 'Enter your room to start' : plan.needed <= 0.5 ? 'All maxed' : `${money(plan.needed)} of room left`],
          ['month', CalendarDays, 'Monthly split', `Where should ${MONTHS[ym.month - 1]}'s savings go?`, closed ? 'Month closed · recorded split' : `${money(amt)} to place`],
        ] as const).map(([id, Icon, name, q, stat]) => {
          const on = tab === id;
          return (
            <button key={id} type="button" onClick={() => setTab(id)} aria-pressed={on}
              className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition ${on ? 'border-[#10281f] bg-[#10281f] text-[#f6f1e4] shadow-[0_2px_0_#e3a21a]' : 'border-slate-300/60 bg-[var(--card)] text-slate-900 hover:border-slate-400'}`}>
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${on ? 'bg-white/15 text-[#f0c14b]' : 'bg-slate-100 text-slate-500'}`}><Icon size={20} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{name}</span>
                <span className={`mt-0.5 block text-sm leading-snug ${on ? 'text-white/75' : 'text-slate-500'}`}>{q}</span>
                <span className={`tabular mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${on ? 'bg-white/15 text-[#f0c14b]' : 'bg-slate-100 text-slate-600'}`}>{stat}</span>
              </span>
            </button>
          );
        })}
      </div>

      {tab === 'year' && (<>
      {/* hero */}
      <section className="hero-ink rounded-3xl p-5 sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-10">
          <HeroRing pct={noRoom ? 0 : plan.pctFilled} size={148} stroke={13}>
            <div><p className="tabular text-3xl font-semibold tracking-tight">{noRoom ? '—' : `${plan.pctFilled.toFixed(2)}%`}</p><p className="text-xs text-white/70">already used</p></div>
          </HeroRing>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/70">{year} contribution room · {monthsLabel}</p>
            <h2 className="display mt-2 text-4xl leading-[1.05] sm:text-5xl">{headline}</h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/80">
              {noRoom ? `Enter your TFSA, RRSP and FHSA room for ${year} below. Everything else is calculated for you.`
                : plan.needed <= 0.5 ? 'Nothing left to contribute this year.'
                : <>You have <b className="text-white">{money(plan.needed)}</b> of room left. Savings above your emergency fund can cover <b className="text-white">{money(plan.fundedBySavings)}</b>, and predicted savings the rest.</>}
            </p>
          </div>
        </div>
        {!noRoom && (
          <dl className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-white/15 text-sm sm:grid-cols-4">
            {[
              ['Room left', plan.needed, ''],
              ['From savings now', plan.fundedBySavings, ''],
              ['Per month', plan.perMonth, '/mo'],
              ['Shortfall', plan.gap, ''],
            ].map(([label, v, suf]) => (
              <div key={label as string} className="bg-white/[.06] px-4 py-3.5">
                <dt className="text-xs text-white/65">{label}</dt>
                <dd className="tabular mt-1 text-xl font-semibold"><CountUp value={v as number} format={n => money(n)} />{suf}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <StepHead n={1} title="Enter your room" text="Per person and account. Everything below recalculates from it." />
      <div className="grid gap-4 sm:gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <Card title={`Your ${year} room`} subtitle="Copy it from CRA My Account. Contributed = already put in this year."
            right={<div className="flex gap-2">
              {prevYearHasData && noRoom && <button className={btnGhost} onClick={copyFromPrev}><Copy size={14} />Copy {year - 1}</button>}
              <button className={btnCls} onClick={save} disabled={!dirty || saveRooms.isPending}>{saveRooms.isPending ? 'Saving…' : dirty ? 'Save room' : 'Saved'}</button>
            </div>}>
            {people.length === 0 ? (
              <EmptyState title="Add people first" text="Contribution room is tracked per person." action={<Link to="/settings" className={btnCls}>Open settings</Link>} />
            ) : (
              <div className="space-y-5">
                {people.map(p => (
                  <div key={p.id}>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-[0.1em] text-slate-400">{p.name}</p>
                    <div className="space-y-2">
                      {REGISTERED.map(t => {
                        const v = draft.get(k(p.id, t)) ?? { room: 0, contributed: 0 };
                        return (
                          <div key={t} className="grid grid-cols-[84px_1fr_1fr] items-center gap-2 sm:grid-cols-[120px_1fr_1fr] sm:gap-3">
                            <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ background: ACCOUNT_META[t].color }} />{t}
                            </span>
                            <label className="block"><span className="mb-0.5 block text-[11px] text-slate-400">Room</span><MoneyInput value={v.room} onChange={n => edit(p.id, t, { room: n })} /></label>
                            <label className="block"><span className="mb-0.5 block text-[11px] text-slate-400">Contributed</span><MoneyInput value={v.contributed} onChange={n => edit(p.id, t, { contributed: n })} /></label>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
        <div className="lg:col-span-2">
      <Card title="Money available to fill it" subtitle="Savings above your emergency fund, plus predicted savings">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 text-sm">
          {[
            ['Savings accounts', money(cash), 'balance today'],
            ['Kept for emergencies', money(Math.min(cash, target)), `${em.targetMonths} months of living costs`],
            ['Available to invest', money(excess), excess > 0 ? 'above your emergency fund' : 'emergency fund not full yet'],
            [`Predicted savings ${isThis ? `rest of ${year}` : year}`, money(predictedSavings(year)), `${money(surplus)}/month`],
          ].map(([l, v, h]) => (
            <div key={l}><dt className="text-xs text-slate-400">{l}</dt><dd className="tabular mt-1 text-2xl font-semibold tracking-tight text-slate-900">{v}</dd><dd className="text-xs text-slate-500">{h}</dd></div>
          ))}
        </dl>
        {em.state === 'under' && <p className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" />Your emergency fund is {money(-em.diff)} short, so nothing is taken from savings. Contributions come from predicted savings only.</p>}
      </Card>

        </div>
      </div>

      <StepHead n={2} title="What to do" text="Follow these in order to fill the room you entered." />
          <Card title="Your action list" subtitle={noRoom ? undefined : `Based on ${money(surplus)}/month predicted savings and ${money(excess)} above your emergency fund`}>
            {noRoom ? <p className="text-sm text-slate-500">Advice appears once you've entered some room.</p> : (
              <ol className="space-y-3">
                {plan.advice.map((a, i) => (
                  <li key={i} className="flex gap-3 text-sm leading-relaxed text-slate-700">
                    <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full ${a.tone === 'good' ? 'bg-emerald-50 text-emerald-600' : a.tone === 'warn' ? 'bg-amber-50 text-amber-600' : 'bg-indigo-50 text-indigo-600'}`}>
                      {a.tone === 'good' ? <CheckCircle2 size={14} /> : a.tone === 'warn' ? <AlertTriangle size={14} /> : <ArrowRight size={14} />}
                    </span>
                    <span>{a.text}</span>
                  </li>
                ))}
              </ol>
            )}
            {!isThis && !noRoom && <p className="mt-4 flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-500"><Sparkles size={14} className="mt-0.5 shrink-0" />The {year} plan only counts savings that the earlier years' plans don't already use.</p>}
          </Card>
      <p className="px-1 text-xs text-slate-400">Confirm official limits and carry-forward in CRA My Account. This tool only uses the numbers you enter.</p>

      {/* per-account breakdown */}
      {!noRoom && (<>
        <StepHead n={3} title="Account by account" text="What is done, what comes from savings now, and what to set up monthly." />
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-6 xl:grid-cols-3">
          {plan.rows.filter(r => r.room > 0).map(r => <AccountCard key={r.key} r={r} />)}
        </div>
      </>)}

      </>)}

      {tab === 'month' && (<>
      <StepHead n={1} title="Split the month" text="Emergency fund first, then your target ratios, never past an account's remaining room." />
      <div className="grid gap-4 sm:gap-6 min-[1700px]:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] min-[1700px]:items-start">
      <EmergencyFund s={em} />

      {/* this month's savings */}
      <Card title={`Where should ${MONTHS[ym.month - 1]}'s savings go?`} subtitle={`${closed ? 'Using what you recorded as invested' : `Emergency fund first, then by ratio, capped at ${ym.year}'s remaining room`}`}
        right={<div className="flex flex-wrap items-center gap-3"><Link to="/settings" className="text-xs text-indigo-600 underline">edit ratios</Link></div>}>
        {closed ? (
          <div className="space-y-3 text-sm">
            <p className="rounded-xl bg-emerald-50 px-3 py-2.5 text-emerald-800">{MONTHS[ym.month - 1]} is closed, so the buy plan only uses what you recorded under <b>Into investments</b> on the Monthly entry. Savings that went to your savings account are not invested here.</p>
            {recorded.length === 0 ? <p className="text-slate-500">Nothing was recorded as invested this month.</p> : (
              <ul className="space-y-1.5">
                {recorded.map(i => { const a = accounts.find(x => x.id === i.account_id); return (
                  <li key={i.account_id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5"><span>{a ? accLabel(a) : 'Account'}</span><b className="tabular">{money(i.amount)}</b></li>
                ); })}
                <li className="flex items-center justify-between gap-2 pt-1 text-slate-600"><span>Total invested</span><b className="tabular text-slate-900">{money(sum(recorded.map(i => i.amount)))}</b></li>
              </ul>
            )}
            <Link to={`/month?y=${ym.year}&m=${ym.month}`} className="inline-block text-xs font-medium text-indigo-600 underline">Change it on the Monthly entry</Link>
          </div>
        ) : (<>
        <div className="mb-4 flex items-center gap-3 text-sm">Amount to place
          <div className="w-40"><MoneyInput value={amt} onChange={setAmount} /></div>
          {amount != null && <button className="text-xs text-slate-500 underline" onClick={() => setAmount(null)}>reset to {sel?.actual != null ? 'actual' : 'predicted'}</button>}
        </div>
        <div className="grid items-center gap-4 md:grid-cols-2">
          <ResponsiveContainer width="100%" height={200}>
            <PieChart>
              <Pie data={rec?.lines.map(l => ({ name: ACCOUNT_META[l.account].short, value: l.amount })) ?? []} dataKey="value" innerRadius={50} outerRadius={85} stroke="none" paddingAngle={2}>
                {rec?.lines.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip content={<ChartTooltip />} />
            </PieChart>
          </ResponsiveContainer>
          <ul className="space-y-2 text-sm">
            {rec?.lines.map((l, i) => (
              <li key={l.account + i} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
                <span><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />{ACCOUNT_META[l.account].short}<span className="ml-2 text-xs text-slate-500">{l.reason}</span></span>
                <b className="tabular">{money(l.amount)}</b>
              </li>
            ))}
            {rec && rec.unallocated > 0.5 && <li className="text-amber-600">{money(rec.unallocated)} unallocated — all rooms are full; consider the savings account.</li>}
          </ul>
        </div>
        {nonreg.length > 1 && (
          <div className="mt-4 rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/60">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-800">Split between your non-registered accounts</p>
              <span className={`tabular rounded-full px-2.5 py-0.5 text-xs font-semibold ${Math.abs(splitSum - 100) < 0.05 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>Total {splitSum.toFixed(2)}%{Math.abs(splitSum - 100) < 0.05 ? ' ✓' : ' · scaled to 100%'}</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {nonreg.map(a => (
                <label key={a.id} className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200/70 focus-within:ring-2 focus-within:ring-indigo-300">
                  <span className="min-w-0 truncate text-sm font-medium text-slate-800">{accLabel(a)}</span>
                  <span className="flex items-center gap-1">
                    <input type="number" min={0} max={100} step={5} className="tabular w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-right text-sm font-medium" value={splitOf(a.id)} aria-label={`Share for ${accLabel(a)}`} onChange={e => setShare(a.id, Number(e.target.value) || 0)} />
                    <span className="text-sm text-slate-400">%</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
        </>)}
      </Card>
      </div>

      <StepHead n={2} title="Place the orders" text="The exact buys to make in each account." />
      <InvestSuggestions year={ym.year} month={ym.month} items={buyItems} allAccounts={accounts.filter(a => isInvested(a.type))} locked={!closed} />
      </>)}
    </div>
  );
}


function StepHead({ n, title, text }: { n: number; title: string; text: string }) {
  return (
    <div className="flex items-start gap-3 pt-2">
      <span className="tabular grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#10281f] text-sm font-semibold text-[#f0c14b]">{n}</span>
      <div><h2 className="text-lg font-semibold leading-8 tracking-tight text-slate-900">{title}</h2><p className="-mt-0.5 flex items-start gap-1.5 text-sm text-slate-500"><Info size={14} className="mt-0.5 shrink-0 text-slate-400" />{text}</p></div>
    </div>
  );
}

function AccountCard({ r }: { r: RoomRowOut }) {
  const [name, t] = r.key.split('|') as [string, AccountType];
  const color = ACCOUNT_META[t].color;
  const pct = (n: number) => `${Math.min(100, (n / r.room) * 100)}%`;
  const tone = r.status === 'maxed' ? 'green' : r.status === 'on-track' ? 'indigo' : 'amber';
  return (
    <div className="rounded-3xl border border-slate-200/70 bg-white/95 p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03),0_8px_24px_-12px_rgba(15,23,42,0.08)]">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900"><span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{t}</p>
          <p className="text-xs text-slate-400">{name}</p>
        </div>
        <Badge tone={tone}>{r.status === 'maxed' ? 'Maxed' : r.status === 'on-track' ? 'On track' : 'Short'}</Badge>
      </div>
      <p className="tabular mt-4 text-2xl font-semibold tracking-tight text-slate-900">{money(r.remaining)}<span className="ml-1.5 text-sm font-normal text-slate-400">left of {money(r.room)}</span></p>
      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${t} funding split`}>
        <div style={{ width: pct(r.contributed), background: color }} />
        <div style={{ width: pct(r.fromSavings), background: color, opacity: 0.55 }} />
        <div style={{ width: pct(r.fromMonthly), background: color, opacity: 0.28 }} />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <div><dt className="text-slate-400">Done</dt><dd className="tabular font-medium text-slate-800">{money(r.contributed)}</dd></div>
        <div><dt className="text-slate-400">From savings</dt><dd className="tabular font-medium text-slate-800">{money(r.fromSavings)}</dd></div>
        <div><dt className="text-slate-400">Monthly</dt><dd className="tabular font-medium text-slate-800">{money(r.perMonth)}</dd></div>
      </dl>
      {r.shortfall > 0.5 && <p className="mt-3 text-xs font-medium text-amber-600">{money(r.shortfall)} can't be covered yet</p>}
    </div>
  );
}
