/**
 * تفقيط المبالغ بالعربية كما في فواتير البرنامج القديم:
 * 103.27 → «فقط مائة وثلاثة دنانير أردنية وسبعة وعشرون قرشاً لا غير»
 * الدينار = 100 قرش (يُقرَّب لأقرب قرش).
 */
const UNITS = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
const TEENS = ['عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

/** 0..999 بالكلمات */
function below1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100), r = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (r) {
    if (r < 10) parts.push(UNITS[r]);
    else if (r < 20) parts.push(TEENS[r - 10]);
    else parts.push(r % 10 ? `${UNITS[r % 10]} و${TENS[Math.floor(r / 10)]}` : TENS[Math.floor(r / 10)]);
  }
  return parts.join(' و');
}

/** المعدود حسب العدد: مفرد، مثنى، جمع (3–10)، تمييز منصوب (11+) */
function counted(n: number, f: { one: string; two: string; few: string; many: string }): string {
  if (n === 1) return f.one;
  if (n === 2) return f.two;
  const r = n % 100;
  if (r >= 3 && r <= 10) return `${below1000(n)} ${f.few}`;
  return `${below1000(n)} ${f.many}`;
}

const THOUSAND = { one: 'ألف', two: 'ألفان', few: 'آلاف', many: 'ألفاً' };
const MILLION = { one: 'مليون', two: 'مليونان', few: 'ملايين', many: 'مليوناً' };

/** عدد صحيح بالكلمات */
export function numberToArabicWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return 'صفر';
  const parts: string[] = [];
  const m = Math.floor(n / 1_000_000), t = Math.floor((n % 1_000_000) / 1000), rest = n % 1000;
  if (m) parts.push(counted(m, MILLION));
  if (t) parts.push(counted(t, THOUSAND));
  if (rest) parts.push(below1000(rest));
  return parts.join(' و');
}

/** صيغة العملة حسب آخر رقمين */
function currencyWord(n: number, f: { one: string; two: string; few: string; many: string }): string {
  const r = n % 100;
  if (n === 0) return f.many;
  if (r === 1 && n === 1) return f.one;
  if (r === 2 && n === 2) return f.two;
  if (r >= 3 && r <= 10) return f.few;
  if (r === 0 || r === 1 || r === 2) return f.one; // مائة دينار، ألف دينار
  return f.many;
}
const DINAR = { one: 'دينار أردني', two: 'ديناران أردنيان', few: 'دنانير أردنية', many: 'ديناراً أردنياً' };
const QIRSH = { one: 'قرش', two: 'قرشان', few: 'قروش', many: 'قرشاً' };

/** المبلغ بالكلمات: «فقط ... لا غير» */
export function amountInWords(amount: number): string {
  const totalQ = Math.round(Math.abs(amount) * 100);
  const dinars = Math.floor(totalQ / 100), qirsh = totalQ % 100;
  const parts: string[] = [];
  if (dinars) parts.push(dinars === 1 || dinars === 2 ? currencyWord(dinars, DINAR) : `${numberToArabicWords(dinars)} ${currencyWord(dinars, DINAR)}`);
  if (qirsh) parts.push(qirsh === 1 || qirsh === 2 ? currencyWord(qirsh, QIRSH) : `${numberToArabicWords(qirsh)} ${currencyWord(qirsh, QIRSH)}`);
  if (!parts.length) parts.push('صفر دينار');
  return `فقط ${parts.join(' و')} لا غير`;
}
