export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch('/api' + path, {
    method: opts.method ?? 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const json = await res.json().catch(() => ({ ok: false, error: 'رد غير صالح من الخادم' }));
  if (!json.ok) throw new Error(json.error ?? 'خطأ');
  return json.data as T;
}

export const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const fmt3 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmt0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
/** مبلغ بالدينار بثلاث منازل (فلس) */
export const jd = (v: number | null | undefined) => fmt3.format(Number(v ?? 0));
/** عدد أو وزن */
export const qn = (v: number | null | undefined) => (v ? fmt0.format(Number(v)) : '');

export interface Party { id: number; name: string; phone?: string | null }
