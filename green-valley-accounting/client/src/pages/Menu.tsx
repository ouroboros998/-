import { useEffect, useState } from 'react';
import { api, jd, today, can, type Me, type Role } from '../api';

/** خيار فرعي: يفتح شاشة، وقد يحمل إعداداً مسبقاً للشاشة */
export interface MenuItem { label: string; page?: string; opts?: Record<string, unknown>; min?: Role; soon?: boolean }
export interface Section { id: string; label: string; min?: Role; items: MenuItem[] }

/** نفس أقسام البرنامج الأصلي وترتيبها، كل خيار يفتح شاشته في البرنامج الجديد */
export const SECTIONS: Section[] = [
  { id: 'daily', label: 'العمليات اليومية', items: [
    { label: 'إدخال العمليات اليومية', page: 'sales' },
    { label: 'تثبيت البضائع', page: 'intake' },
    { label: 'تعبئة رسوم البلدية', page: 'cash', opts: { kind: 'fees_paid' }, min: 'accountant' },
    { label: 'تعبئة الضريبة', page: 'cash', opts: { kind: 'tax_paid' }, min: 'accountant' },
    { label: 'مراجعة اليومية حسب الفاتورة', page: 'invoices' },
    { label: 'مراجعة اليومية حسب التاريخ', page: 'daybook' },
    { label: 'فواتير اليوم قبل الترحيل', page: 'invoices', opts: { unposted: true } },
  ] },
  { id: 'buyers', label: 'بيانات المشتري', items: [
    { label: 'صفحة المشتري (كشف حساب)', page: 'buyerStmt' },
    { label: 'صفحة المشتري / نقديات', page: 'receipts' },
    { label: 'كامل مديونية المشتري', page: 'collection' },
    { label: 'قائمة المشترين', page: 'buyers' },
  ] },
  { id: 'farmers', label: 'بيانات المزارع', items: [
    { label: 'صرف فواتير المزارعين', page: 'payouts' },
    { label: 'كشف حساب مزارع', page: 'farmerStmt' },
    { label: 'كشف استحقاقات المزارعين', page: 'entitlements' },
    { label: 'فواتير المزارعين', page: 'invoices' },
    { label: 'قائمة المزارعين', page: 'farmers' },
  ] },
  { id: 'intake', label: 'تثبيت البضائع', items: [
    { label: 'تثبيت البضائع', page: 'intake' },
    { label: 'كشف البيات (الباقي)', page: 'leftover' },
  ] },
  { id: 'accounts', label: 'فتح الحساب', items: [
    { label: 'فتح حساب مشترٍ', page: 'buyers', opts: { add: true } },
    { label: 'فتح حساب مزارع', page: 'farmers', opts: { add: true } },
  ] },
  { id: 'import', label: 'المستورد', items: [
    { label: 'بيع مستورد (عادي/وزن)', page: 'sales', opts: { mode: 'import_piece' } },
    { label: 'فواتير المستورد من/إلى', page: 'invoices' },
  ] },
  { id: 'accounting', label: 'المحاسبة', items: [
    { label: 'إدخال عمليات القبض', page: 'receipts' },
    { label: 'النتائج', page: 'results', min: 'accountant' },
  ] },
  { id: 'collection', label: 'كشوفات التحصيل', items: [
    { label: 'كشف التحصيل (خارجي/الكل)', page: 'collection' },
    { label: 'كشف حساب مشترٍ', page: 'buyerStmt' },
  ] },
  { id: 'print', label: 'الطباعة', items: [
    { label: 'النتائج', page: 'results', min: 'accountant' },
    { label: 'طباعة فواتير المزارعين', page: 'invoices' },
    { label: 'كشف التحصيل', page: 'collection' },
    { label: 'استحقاقات المزارعين', page: 'entitlements' },
  ] },
  { id: 'employees', label: 'الموظفون', min: 'accountant', items: [{ label: 'الرواتب والسلف', page: 'employees' }] },
  { id: 'expenses', label: 'المصاريف', min: 'accountant', items: [{ label: 'تعبئة وكشف المصاريف', page: 'expenses' }] },
  { id: 'subsidy', label: 'الدعم والمسترد', min: 'accountant', items: [{ label: 'الدعم والمسترد وأرصدته', page: 'subsidies' }] },
  { id: 'cash', label: 'الصندوق', min: 'accountant', items: [
    { label: 'حركات الصندوق', page: 'cash' },
    { label: 'الشيكات', page: 'cheques' },
  ] },
  { id: 'crates', label: 'الخشب', items: [{ label: 'العبوات المستردة', page: 'crates' }] },
  { id: 'posting', label: 'الترحيل', min: 'accountant', items: [{ label: 'ترحيل بيانات اليوم', page: 'posting' }] },
];

/** الأزرار الجانبية السريعة كما في البرنامج الأصلي */
export const QUICK: MenuItem[] = [
  { label: 'تعديلات اليوم', page: 'audit', opts: { today: true }, min: 'owner' },
  { label: 'تعديلات من وإلى', page: 'audit', min: 'owner' },
  { label: 'لوحة التعديلات', page: 'edits', min: 'accountant' },
  { label: 'كشف البيات', page: 'leftover' },
];

export function Home({ me, go }: { me: Me; go: (page: string, opts?: Record<string, unknown>) => void }) {
  const sections = SECTIONS.filter((s) => !s.min || can(me, s.min));
  const [sel, setSel] = useState(sections[0].id);
  const [d, setD] = useState<any>(null);
  useEffect(() => { api('/reports/daily?date=' + today()).then(setD).catch(() => {}); }, []);
  const section = sections.find((s) => s.id === sel) ?? sections[0];
  const items = section.items.filter((i) => !i.min || can(me, i.min));

  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>الرئيسية</h1><div className="muted">اختر القسم ثم الخيار. اختصارات: F2 البيع، F3 التثبيت، F4 القبض، F6 التسديد</div></div>
        <div className="num" style={{ fontSize: 22, fontWeight: 700 }}>{today()}</div>
      </div>
      {d && (
        <div className="grid g4">
          <div className="card stat"><div className="label">مبيعات اليوم</div><div className="value">{jd(d.totalGross)}</div></div>
          <div className="card stat"><div className="label">عمولة اليوم</div><div className="value pos">{jd(d.totalCommission)}</div></div>
          <div className="card stat"><div className="label">المقبوض اليوم</div><div className="value">{jd(d.payments)}</div></div>
          <div className="card stat"><div className="label">المصروف للمزارعين</div><div className="value">{jd(d.payouts)}</div></div>
        </div>
      )}
      <div className="menu-grid">
        <div className="card menu-col">
          <div className="menu-title">الأقسام</div>
          {sections.map((s) => (
            <button key={s.id} className={'menu-row ' + (s.id === sel ? 'on' : '')} onClick={() => setSel(s.id)} onDoubleClick={() => items[0]?.page && go(items[0].page!, items[0].opts)}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="card menu-col">
          <div className="menu-title">{section.label}</div>
          {items.map((i) => (
            <button key={i.label} className="menu-row action" disabled={i.soon || !i.page} onClick={() => i.page && go(i.page, i.opts)}>
              {i.label}{i.soon && <span className="badge" style={{ marginInlineStart: 8 }}>قريباً</span>}
            </button>
          ))}
        </div>
        <div className="menu-quick">
          {QUICK.filter((q) => !q.min || can(me, q.min)).map((q) => (
            <button key={q.label} className="btn quick" onClick={() => q.page && go(q.page, q.opts)}>{q.label}</button>
          ))}
          <button className="btn primary quick" onClick={() => go('sales')}>بيع جديد (F2)</button>
          <button className="btn quick" onClick={() => go('receipts')}>قبض (F4)</button>
        </div>
      </div>
    </div>
  );
}
