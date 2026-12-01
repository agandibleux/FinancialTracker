import { apiFetch } from '../local/routes';

/** Records stored in the synced database (settings rows 'kv:<key>'), so they reach every device. */
export const fetchKv = async (): Promise<Record<string, string>> => (await apiFetch('/api/synced-kv')).json();
export const putKv = (key: string, value: string | null) => { apiFetch('/api/synced-kv', { method: 'PUT', body: JSON.stringify({ key, value }) }).catch(() => { /* retried on next edit */ }); };

/** Pushes the entries that differ between two key→JSON maps. */
export function pushDiff(prev: Record<string, string>, next: Record<string, string>) {
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) if (prev[k] !== next[k]) putKv(k, next[k] ?? null);
}
