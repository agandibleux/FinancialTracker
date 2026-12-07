import { useEffect, useSyncExternalStore } from 'react';

export type ModePref = 'light' | 'dark' | 'system';
const KEY = 'planner-color-mode';
const listeners = new Set<() => void>();
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

const read = (): ModePref => { try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; } };
let pref: ModePref = read();
const emit = () => listeners.forEach(l => l());
media?.addEventListener('change', emit);

export function setModePref(p: ModePref) {
  pref = p;
  try { p === 'system' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, p); } catch { /* private mode: lasts for this visit */ }
  emit();
}

/** The mode in force right now: the saved choice, or the system's when none was saved. */
export const resolveMode = (): 'light' | 'dark' => pref === 'system' ? (media?.matches ? 'dark' : 'light') : pref;

export function useColorMode() {
  const mode = useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, resolveMode, () => 'light' as const);
  return { mode, pref, toggle: () => setModePref(mode === 'dark' ? 'light' : 'dark') };
}

/** Writes the mode onto <html> so plain CSS can follow it. Signed-out pages stay light. */
export function useApplyMode(allowDark: boolean) {
  const { mode } = useColorMode();
  const eff = allowDark ? mode : 'light';
  useEffect(() => {
    const el = document.documentElement;
    if (el.dataset.mode && el.dataset.mode !== eff) { el.classList.add('mode-fade'); setTimeout(() => el.classList.remove('mode-fade'), 450); }
    el.dataset.mode = eff;
  }, [eff]);
  return eff;
}
