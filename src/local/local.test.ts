import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveKey, newSalt, open, readSalt, seal, WrongPassphrase } from './crypto';
import { exportDb, openDb } from './db';
import { dispatch } from './routes';

const wasm = readFileSync('node_modules/sql.js/dist/sql-wasm.wasm');

describe('vault crypto', () => {
  it('round-trips and rejects a wrong passphrase', async () => {
    const salt = newSalt(), data = new TextEncoder().encode('SQLite format 3\0 hello');
    const vault = await seal(data, await deriveKey('correct horse', salt), salt);
    expect(Array.from(readSalt(vault))).toEqual(Array.from(salt));
    expect(new TextDecoder().decode(await open(vault, await deriveKey('correct horse', salt)))).toBe('SQLite format 3\0 hello');
    await expect(open(vault, await deriveKey('wrong', salt))).rejects.toBeInstanceOf(WrongPassphrase);
  });
});

describe('local api', () => {
  beforeAll(async () => { await openDb(null, wasm); });

  it('saves a month and summarises it', async () => {
    await dispatch('PUT', '/api/people', [{ name: 'Me' }]);
    const cat = (await dispatch('POST', '/api/categories', { name: 'Rent', kind: 'fixed', default_amount: 1000 })) as { id: number };
    await dispatch('PUT', '/api/months/2026/3', { note: 'n', income: [{ person_id: ((await dispatch('GET', '/api/people')) as any[])[0].id, source: 'Salary', amount: 5000 }], expenses: [{ category_id: cat.id, amount: 1200 }], savings: { to_cash: 100, to_investments: 200, note: '' } });
    const [m] = (await dispatch('GET', '/api/months')) as any[];
    expect(m).toMatchObject({ year: 2026, month: 3, income: 5000, expenses: 1200, fixed: 1200, predicted: 3800, actual: 300 });
    expect(await dispatch('GET', '/api/months/2026/3')).toMatchObject({ note: 'n', income: [{ amount: 5000 }] });
  });

  it('cascades deletes (foreign keys on) and survives export/reopen', async () => {
    const [{ id: catId }] = (await dispatch('GET', '/api/categories')) as { id: number }[];
    await dispatch('DELETE', `/api/categories/${catId}`);
    expect(await dispatch('GET', '/api/expenses')).toEqual([]);
    const bytes = exportDb();
    await openDb(bytes, wasm);
    expect(((await dispatch('GET', '/api/people')) as any[])[0].name).toBe('Me');
    // foreign_keys must still be enforced after export()
    await expect(dispatch('PUT', '/api/accounts', [{ person_id: 999, type: 'TFSA', name: 'x', balance: 1 }])).rejects.toThrow();
  });
});

describe('fixed costs per year', () => {
  it('stores a yearly amount and monthly overrides, and applies them to entered months', async () => {
    await openDb(null, wasm);
    await dispatch('PUT', '/api/people', [{ name: 'Me' }]);
    const pid = ((await dispatch('GET', '/api/people')) as any[])[0].id;
    const rent = (await dispatch('POST', '/api/categories', { name: 'Rent', kind: 'fixed', default_amount: 1000 })) as { id: number };
    await dispatch('PUT', '/api/months/2026/1', { income: [{ person_id: pid, source: 'Salary', amount: 5000 }], expenses: [{ category_id: rent.id, amount: 1000 }] });
    await dispatch('PUT', '/api/months/2026/2', { income: [{ person_id: pid, source: 'Salary', amount: 5000 }], expenses: [{ category_id: rent.id, amount: 1000 }] });
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: rent.id, year: 2026, month: 0, amount: 1200 }, { category_id: rent.id, year: 2026, month: 2, amount: 1350 }]);
    expect(await dispatch('GET', '/api/fixed-plan')).toHaveLength(2);
    expect(await dispatch('POST', '/api/fixed-plan/apply', { year: 2026 })).toEqual({ months: 2 });
    const rentIn = async (m: number) => ((await dispatch('GET', `/api/months/2026/${m}`)) as any).expenses.find((e: any) => e.category_id === rent.id).amount;
    expect(await rentIn(1)).toBe(1200);
    expect(await rentIn(2)).toBe(1350);
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: rent.id, year: 2026, month: 2, amount: null }]); // clear the override
    expect(await dispatch('GET', '/api/fixed-plan')).toHaveLength(1);
    await dispatch('DELETE', `/api/categories/${rent.id}`); // plan rows go with the category
    expect(await dispatch('GET', '/api/fixed-plan')).toEqual([]);
  });
});

describe('fixed cost changes flow into entered months', () => {
  it('rewrites every month without its own override, and the yearly total follows', async () => {
    await openDb(null, wasm);
    await dispatch('PUT', '/api/people', [{ name: 'Me' }]);
    const pid = ((await dispatch('GET', '/api/people')) as any[])[0].id;
    const rent = (await dispatch('POST', '/api/categories', { name: 'Rent', kind: 'fixed', default_amount: 1000 })) as { id: number };
    for (const m of [1, 2, 3]) await dispatch('PUT', `/api/months/2026/${m}`, { income: [{ person_id: pid, source: 'Salary', amount: 5000 }], expenses: [{ category_id: rent.id, amount: 1000 }] });
    const rentIn = async (m: number) => ((await dispatch('GET', `/api/months/2026/${m}`)) as any).expenses.find((e: any) => e.category_id === rent.id)?.amount;
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: rent.id, year: 2026, month: 2, amount: 1500 }]); // manual month
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: rent.id, year: 2026, month: 0, amount: 1200 }]);
    expect([await rentIn(1), await rentIn(2), await rentIn(3)]).toEqual([1200, 1500, 1200]);
    const fixedTotal = async () => ((await dispatch('GET', '/api/months')) as any[]).reduce((t, m) => t + m.fixed, 0);
    expect(await fixedTotal()).toBe(3900);
    await dispatch('PUT', `/api/categories/${rent.id}`, { name: 'Rent', kind: 'fixed', counts_as_living: 0, default_amount: 900 });
    expect(await fixedTotal()).toBe(3900); // the year has its own amount, so the default changes nothing
  });
});

describe('editing a fixed cost in the monthly entry', () => {
  it('shows up as that month\'s own amount on the Fixed costs page, and typing the plan amount clears it', async () => {
    await openDb(null, wasm);
    await dispatch('PUT', '/api/people', [{ name: 'Me' }]);
    const pid = ((await dispatch('GET', '/api/people')) as any[])[0].id;
    const rent = (await dispatch('POST', '/api/categories', { name: 'Rent', kind: 'fixed', default_amount: 1000 })) as { id: number };
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: rent.id, year: 2026, month: 0, amount: 1200 }]);
    const save = (m: number, amount: number) => dispatch('PUT', `/api/months/2026/${m}`, { income: [{ person_id: pid, source: 'S', amount: 5000 }], expenses: [{ category_id: rent.id, amount }] });
    await save(4, 1200);
    expect(await dispatch('GET', '/api/fixed-plan')).toHaveLength(1); // same as the plan: no exception
    await save(4, 1350);
    expect((await dispatch('GET', '/api/fixed-plan') as any[]).find(r => r.month === 4)).toMatchObject({ year: 2026, amount: 1350 });
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: rent.id, year: 2026, month: 0, amount: 1300 }]); // later plan change keeps April
    expect(((await dispatch('GET', '/api/months/2026/4')) as any).expenses[0].amount).toBe(1350);
    await save(4, 1300);
    expect(((await dispatch('GET', '/api/fixed-plan')) as any[]).filter(r => r.month === 4)).toEqual([]);
    await save(5, 0); // an empty fixed cost is a real exception too
    expect((await dispatch('GET', '/api/fixed-plan') as any[]).find(r => r.month === 5)).toMatchObject({ amount: 0 });
  });
});

describe('three-way merge', () => {
  it('keeps edits made on two devices and propagates deletes', async () => {
    const { mergeDatabases } = await import('./merge');
    await openDb(null, wasm);
    await dispatch('PUT', '/api/people', [{ name: 'Me' }]);
    const rent = (await dispatch('POST', '/api/categories', { name: 'Rent', kind: 'fixed' })) as { id: number };
    const food = (await dispatch('POST', '/api/categories', { name: 'Food', kind: 'variable' })) as { id: number };
    await dispatch('PUT', '/api/months/2026/1', { income: [{ person_id: ((await dispatch('GET', '/api/people')) as any[])[0].id, amount: 100 }], expenses: [{ category_id: rent.id, amount: 10 }] });
    const base = exportDb();

    await dispatch('PUT', '/api/months/2026/2', { expenses: [{ category_id: rent.id, amount: 20 }] }); // device A adds Feb
    await dispatch('DELETE', `/api/categories/${food.id}`);                                              // device A deletes Food
    const a = exportDb();

    await openDb(base, wasm);                                                                              // device B (from base)
    await dispatch('PUT', '/api/months/2026/3', { expenses: [{ category_id: rent.id, amount: 30 }] });    // adds Mar
    await dispatch('POST', '/api/categories', { name: 'Gym', kind: 'variable' });                         // adds Gym
    const b = exportDb();

    await openDb(await mergeDatabases(base, a, b), wasm);
    const months = ((await dispatch('GET', '/api/months')) as any[]).map(m => [m.month, m.expenses]);
    expect(months).toEqual([[1, 10], [2, 20], [3, 30]]);
    expect(((await dispatch('GET', '/api/categories')) as any[]).map(c => c.name).sort()).toEqual(['Gym', 'Rent']);
  });
});

describe('per-user namespacing', () => {
  it('derives separate keys and database names per Google account', async () => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    const { getUser, userKey, dbName } = await import('./auth');
    expect(getUser()).toBeNull();
    store.set('planner-user', JSON.stringify({ sub: 'alice1', email: 'a@x.com', name: 'A' }));
    expect(userKey('planner-applock')).toBe('planner-applock:alice1');
    expect(dbName()).toBe('planner-local:alice1');
    store.set('planner-user', JSON.stringify({ sub: 'bob2', email: 'b@x.com', name: 'B' }));
    expect(dbName()).toBe('planner-local:bob2');
    store.set('planner-user', JSON.stringify({ sub: '../evil', email: '', name: '' }));
    expect(getUser()).toBeNull();
  });

  it('refuses to overwrite a month that has data with an empty save', async () => {
    await openDb(null, wasm);
    await dispatch('PUT', '/api/people', [{ name: 'Me' }]);
    const pid = ((await dispatch('GET', '/api/people')) as any[])[0].id;
    await dispatch('PUT', '/api/months/2026/11', { note: '', income: [{ person_id: pid, source: 'Salary', amount: 5000 }], expenses: [], savings: null });
    await expect(dispatch('PUT', '/api/months/2026/11', { note: '', income: [], expenses: [], savings: null })).rejects.toThrow(/empty/);
    expect(await dispatch('GET', '/api/months/2026/11')).toMatchObject({ income: [{ amount: 5000 }] });
  });
});

describe('changing the yearly fixed amount (end to end)', () => {
  it('moves every month that was untouched or sat at the old amount, keeps real exceptions, and follows into later years', async () => {
    const { baseChangePatch, fixedFor } = await import('../lib/fixedPlan');
    await openDb(null, wasm);
    await dispatch('PUT', '/api/people', [{ name: 'Me' }]);
    const pid = ((await dispatch('GET', '/api/people')) as any[])[0].id;
    const rent = (await dispatch('POST', '/api/categories', { name: 'Rent', kind: 'fixed', default_amount: 1000 })) as { id: number };
    const plan = async () => (await dispatch('GET', '/api/fixed-plan')) as any[];
    const change = async (year: number, v: number) => dispatch('PUT', '/api/fixed-plan', baseChangePatch(await plan(), rent.id, year, v, 1000));
    const grid = async (year: number) => (await plan(), Array.from({ length: 12 }, async (_, i) => fixedFor(await plan(), rent.id, year, i + 1, 1000)));
    const row = async (year: number) => Promise.all(await grid(year));
    for (let m = 1; m <= 12; m++) await dispatch('PUT', `/api/months/2026/${m}`, { income: [{ person_id: pid, source: 'S', amount: 5000 }], expenses: [{ category_id: rent.id, amount: 1000 }] });
    for (let m = 1; m <= 3; m++) await dispatch('PUT', `/api/months/2027/${m}`, { income: [{ person_id: pid, source: 'S', amount: 5000 }], expenses: [{ category_id: rent.id, amount: 1000 }] });
    const entered = async (y: number, m: number) => ((await dispatch('GET', `/api/months/${y}/${m}`)) as any).expenses.find((e: any) => e.category_id === rent.id)?.amount;

    // 1. nothing customised: all 12 months follow, entered months and the summed total too
    await change(2026, 1100);
    expect(await row(2026)).toEqual(Array(12).fill(1100));
    expect(await entered(2026, 7)).toBe(1100);
    expect(((await dispatch('GET', '/api/months')) as any[]).filter(m => m.year === 2026).reduce((t, m) => t + m.fixed, 0)).toBe(13200);

    // 2. a real exception survives later changes; a month typed at the base amount is not an exception
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: rent.id, year: 2026, month: 5, amount: 1500 }]);
    await change(2026, 1200);
    expect((await row(2026))[4]).toBe(1500);
    expect((await row(2026)).filter((v, i) => i !== 4)).toEqual(Array(11).fill(1200));
    expect(await entered(2026, 5)).toBe(1500);
    expect(await entered(2026, 6)).toBe(1200);

    // 3. leftovers stored at an old amount (old data) follow when they equal the amount being replaced
    await dispatch('PUT', '/api/fixed-plan', [1, 2, 3].map(m => ({ category_id: rent.id, year: 2026, month: m, amount: 1200 })));
    await change(2026, 1300);
    expect((await row(2026)).filter((v, i) => i !== 4)).toEqual(Array(11).fill(1300));

    // 4. a month set to the new amount stops being an exception
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: rent.id, year: 2026, month: 8, amount: 1400 }]);
    await change(2026, 1400);
    expect((await plan()).filter(r => r.year === 2026 && r.month === 8)).toEqual([]);

    // 5. later year with no amount of its own carries it, and its entered months follow
    expect(await row(2027)).toEqual(Array(12).fill(1400));
    await change(2026, 1450);
    expect(await entered(2027, 2)).toBe(1450);
    expect(await row(2027)).toEqual(Array(12).fill(1450));

    // 6. a later year with its own amount is left alone
    await change(2027, 1600);
    await change(2026, 1500);
    expect(await row(2027)).toEqual(Array(12).fill(1600));
    expect(await entered(2027, 1)).toBe(1600);

    // 7. back to zero drops the entry from months
    await change(2026, 0);
    expect(await entered(2026, 10)).toBeUndefined();
  });

  it('keeps categories independent', async () => {
    const { baseChangePatch } = await import('../lib/fixedPlan');
    await openDb(null, wasm);
    const a = (await dispatch('POST', '/api/categories', { name: 'A', kind: 'fixed', default_amount: 100 })) as { id: number };
    const b = (await dispatch('POST', '/api/categories', { name: 'B', kind: 'fixed', default_amount: 100 })) as { id: number };
    await dispatch('PUT', '/api/fixed-plan', [{ category_id: b.id, year: 2026, month: 3, amount: 100 }]);
    await dispatch('PUT', '/api/fixed-plan', baseChangePatch([], a.id, 2026, 200, 100));
    expect(((await dispatch('GET', '/api/fixed-plan')) as any[]).filter(r => r.category_id === b.id)).toHaveLength(1);
  });
});
