const TOKEN_KEY = 'gv_token';
let token: string | null = null;
try { token = sessionStorage.getItem(TOKEN_KEY); } catch { /* تخزين غير متاح */ }

export function setToken(t: string | null) {
  token = t;
  try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch { /* */ }
}
export const hasToken = () => !!token;

/** السنة المفتوحة من الأرشيف (فاضي = السنة الحالية) */
const YEAR_KEY = 'mizan_year';
export function getYear(): string { try { return sessionStorage.getItem(YEAR_KEY) ?? ''; } catch { return ''; } }
export function setYear(y: string) { try { y ? sessionStorage.setItem(YEAR_KEY, y) : sessionStorage.removeItem(YEAR_KEY); } catch { /* */ } location.reload(); }

/** يُستدعى عند انتهاء الجلسة ليعرض التطبيق شاشة الدخول */
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const y = getYear();
  if (y) headers['X-Mizan-Year'] = y;
  const res = await fetch('/api' + path, { method: opts.method ?? 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const json = await res.json().catch(() => ({ ok: false, error: 'رد غير صالح من الخادم' }));
  if (res.status === 401 && !path.startsWith('/login')) { setToken(null); onUnauthorized(); }
  if (!json.ok) throw new Error(json.error ?? 'خطأ');
  return json.data as T;
}

export const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const yearStart = () => today().slice(0, 4) + '-01-01';

const fmt3 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmt0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
/** مبلغ بثلاث منازل (فلس) */
export const jd = (v: number | null | undefined) => fmt3.format(Number(v ?? 0));
/** عدد أو وزن */
export const qn = (v: number | null | undefined) => (v ? fmt0.format(Number(v)) : '');

export interface Party { id: number; name: string; phone?: string | null }
export type Role = 'entry' | 'accountant' | 'owner';
export interface Me { id: number; username: string; display_name: string; role: Role }
const RANK: Record<Role, number> = { entry: 1, accountant: 2, owner: 3 };
export const can = (me: Me | null, min: Role) => !!me && RANK[me.role] >= RANK[min];
export const ROLE_LABEL: Record<Role, string> = { entry: 'مدخل بيانات', accountant: 'محاسب', owner: 'صاحب العمل' };

/** طباعة بحجم ورق محدد (A4 أو A5) على طابعة الليزر */
export function printAs(size: 'A4' | 'A5') {
  const id = 'gv-page-size';
  document.getElementById(id)?.remove();
  const st = document.createElement('style');
  st.id = id;
  st.textContent = `@page { size: ${size} portrait; margin: ${size === 'A5' ? '7mm' : '10mm'}; }
    body.print-a5 { font-size: 10.5px; }`;
  document.head.appendChild(st);
  document.body.classList.toggle('print-a5', size === 'A5');
  window.print();
  setTimeout(() => document.body.classList.remove('print-a5'), 500);
}
