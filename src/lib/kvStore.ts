import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchKv, putKv } from './remote';

/**
 * One small JSON value that lives on this device and in the synced database,
 * so it follows you between phone and computer. Works offline from the local copy.
 */
export function useKv<T>(key: string, fallback: T): [T, (v: T) => void] {
  const qc = useQueryClient();
  const kv = useQuery({ queryKey: ['synced-kv'], queryFn: fetchKv }).data;
  const ls = `kv-local:${key}`;
  const [val, setVal] = useState<T>(() => {
    try { const s = localStorage.getItem(ls); return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
  });
  useEffect(() => {
    const raw = kv?.[key];
    if (raw === undefined) return;
    try { setVal(JSON.parse(raw) as T); localStorage.setItem(ls, raw); } catch { /* keep local copy */ }
  }, [kv, key, ls]);
  const set = useCallback((v: T) => {
    const raw = JSON.stringify(v);
    setVal(v);
    try { localStorage.setItem(ls, raw); } catch { /* ignore */ }
    qc.setQueryData<Record<string, string>>(['synced-kv'], old => ({ ...(old ?? {}), [key]: raw }));
    putKv(key, raw);
  }, [qc, key, ls]);
  return [val, set];
}
