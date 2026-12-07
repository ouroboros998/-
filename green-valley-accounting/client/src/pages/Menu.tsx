import { useEffect, useState } from 'react';
import { api, jd, today, type Role } from '../api';
import { Stat } from '../components';
import { Avatar, Icon } from '../icons';

/** تبويب داخل القسم = خيار من خيارات البرنامج الأصلي */
export interface Tab { label: string; page: string; opts?: Record<string, unknown>; min?: Role; key?: string }
export interface Section { id: string; label: string; icon: string; min?: Role; tabs: Tab[] }

/**
 * نفس أقسام البرنامج الأصلي بترتيبها: القائمة مسطّحة من الخارج،
 * وخيارات كل قسم تبويبات داخل صفحته.
 */
export const SECTIONS: Section[] = [
  { id: 'dashboard', label: 'لوحة التحكم', icon: 'grid', tabs: [{ label: 'لوحة التحكم', page: 'dashboard' }] },
  { id: 'daily', label: 'العمليات اليومية', icon: 'daily', tabs: [
    { label: 'إدخال', page: 'sales', key: 'F2' },
    { label: 'مراجعة حسب الفاتورة', page: 'invoices' },
    { label: 'مراجعة حسب التاريخ', page: 'daybook' },
    { label: 'فواتير اليوم قبل الترحيل', page: 'invoices', opts: { today: true } },
    { label: 'النتائج اليومية', page: 'report:dailyResults', min: 'accountant' },
    { label: 'كشف الأسعار', page: 'report:prices' },
    { label: 'مبيع اليوم حسب الصنف', page: 'report:itemsDay' },
    { label: 'تعبئة رسوم البلدية', page: 'cash', opts: { kind: 'fees_paid' }, min: 'accountant' },
    { label: 'تعبئة الضريبة', page: 'cash', opts: { kind: 'tax_paid' }, min: 'accountant' },
  ] },
  { id: 'buyers', label: 'بيانات المشتري', icon: 'users', tabs: [
    { label: 'صفحة المشتري', page: 'buyerStmt', key: 'F7' },
    { label: 'النقديات (القبض)', page: 'receipts' },
    { label: 'كامل مديونية المشترين', page: 'collection' },
    { label: 'قائمة المشترين', page: 'buyers' },
    { label: 'صفحة المشترين التراكمي', page: 'report:buyersCum', min: 'accountant' },
    { label: 'كشف الأسعار/ش', page: 'report:pricesBuyer' },
  ] },
  { id: 'farmers', label: 'بيانات المزارع', icon: 'leaf', tabs: [
    { label: 'صرف فواتير المزارعين', page: 'payouts', key: 'F6' },
    { label: 'كشف المزارع', page: 'farmerStmt', key: 'F8' },
    { label: 'استحقاقات المزارعين', page: 'entitlements' },
    { label: 'فواتير المزارعين', page: 'invoices' },
    { label: 'قائمة المزارعين', page: 'farmers' },
    { label: 'إجمالي مبيع المزارعين', page: 'report:farmerTotals', min: 'accountant' },
    { label: 'كشف المزارعين التراكمي', page: 'report:farmersCum', min: 'accountant' },
    { label: 'كشف سحب المزارع', page: 'report:payouts', min: 'accountant' },
    { label: 'ملخص الشحنة', page: 'report:shipments' },
    { label: 'ملخص الصنف', page: 'report:itemSummary' },
    { label: 'حسب المزرعة', page: 'report:farms', min: 'accountant' },
    { label: 'الاستحقاقات بعمودين', page: 'report:entitlements2', min: 'accountant' },
  ] },
  { id: 'intake', label: 'تثبيت البضائع', icon: 'box', tabs: [
    { label: 'تثبيت البضائع', page: 'intake', key: 'F9' },
    { label: 'كشف البيات', page: 'leftover' },
    { label: 'تفاصيل البيات', page: 'report:leftoverDetails' },
    { label: 'كشف السالب', page: 'report:oversold' },
    { label: 'التثبيت للمحل', page: 'report:intakeShop' },
    { label: 'التثبيت للبلدية', page: 'report:intakeMunicipality' },
  ] },
  { id: 'accounts', label: 'فتح الحساب', icon: 'uplus', tabs: [
    { label: 'حساب مشترٍ', page: 'buyers' },
    { label: 'حساب مزارع', page: 'farmers' },
  ] },
  { id: 'import', label: 'المستورد', icon: 'truck', tabs: [
    { label: 'بيع مستورد', page: 'sales', opts: { mode: 'import_piece' } },
    { label: 'فواتير المستورد', page: 'invoices' },
    { label: 'ترقيم السيارات', page: 'report:importCars', min: 'accountant' },
    { label: 'فاتورة المستورد الإجمالية', page: 'report:importTotal', min: 'accountant' },
    { label: 'مبيع المستورد (الأيام)', page: 'report:importDays', min: 'accountant' },
  ] },
  { id: 'accounting', label: 'المحاسبة', icon: 'calc', tabs: [
    { label: 'إدخال عمليات القبض', page: 'receipts', key: 'F4' },
    { label: 'النتائج', page: 'results', min: 'accountant' },
    { label: 'ضريبة المبيعات', page: 'report:tax', min: 'accountant' },
    { label: 'فحص الميزان', page: 'report:check', min: 'owner' },
  ] },
  { id: 'collection', label: 'كشوفات التحصيل', icon: 'wallet', tabs: [
    { label: 'كشف التحصيل', page: 'collection' },
    { label: 'كشف حساب مشترٍ', page: 'buyerStmt' },
    { label: 'الخشب', page: 'crates' },
    { label: 'آخر دفعة', page: 'report:lastPayment' },
    { label: 'آخر شروة', page: 'report:lastPurchase' },
    { label: 'بعمودين', page: 'report:collection2' },
    { label: 'نقل الأسماء داخلي/خارجي', page: 'moveBuyers', min: 'accountant' },
    { label: 'كشف تحصيل الخشب', page: 'report:crates' },
  ] },
  { id: 'print', label: 'الطباعة', icon: 'print', tabs: [
    { label: 'فهرس الطباعة', page: 'printIndex' },
    { label: 'فواتير المزارعين', page: 'invoices' },
    { label: 'كشف التحصيل', page: 'collection' },
    { label: 'فواتير مصروفة', page: 'report:paidInvoices', min: 'accountant' },
    { label: 'حسب الصنف والبائع', page: 'report:salesDetail' },
    { label: 'النتائج اليومية', page: 'report:dailyResults', min: 'accountant' },
    { label: 'استحقاقات المزارعين', page: 'entitlements' },
    { label: 'النتائج', page: 'results', min: 'accountant' },
  ] },
  { id: 'employees', label: 'الموظفون', icon: 'brief', min: 'accountant', tabs: [{ label: 'الرواتب والسلف', page: 'employees' },{ label: 'كشف تقاضي الموظفين', page: 'report:employees' }] },
  { id: 'expenses', label: 'المصاريف', icon: 'coin', min: 'accountant', tabs: [{ label: 'تعبئة وكشف المصاريف', page: 'expenses' }] },
  { id: 'subsidy', label: 'الدعم والمسترد', icon: 'hand', min: 'accountant', tabs: [{ label: 'الدعم والمسترد', page: 'subsidies' },{ label: 'الدعم التراكمي', page: 'report:subsidyCum' }] },
  { id: 'cash', label: 'الصندوق', icon: 'safe', min: 'accountant', tabs: [
    { label: 'حركات الصندوق', page: 'cash' },
    { label: 'الشيكات', page: 'cheques' },
    { label: 'الميزان والخلاصة', page: 'report:cashBalance', min: 'owner' },
    { label: 'الميزانية العامة', page: 'report:budget', min: 'owner' },
    { label: 'كشف الشيكات', page: 'report:cheques' },
  ] },
  { id: 'charts', label: 'مخططات', icon: 'chart', min: 'accountant', tabs: [{ label: 'النتائج', page: 'results' },{ label: 'العمولة والعتالة الشهري', page: 'report:chartIncome' },{ label: 'الخام والصافي', page: 'report:chartGross' },{ label: 'الدعم والمسترد', page: 'report:chartSubsidy' }] },
  { id: 'posting', label: 'الترحيل', icon: 'lock', min: 'accountant', tabs: [{ label: 'ترحيل البيانات', page: 'posting' }] },
  { id: 'edits', label: 'التعديلات', icon: 'edit', tabs: [
    { label: 'لوحة التعديلات', page: 'editsPanel', min: 'accountant' },
    { label: 'تعديلات اليوم ومن/إلى', page: 'audit', min: 'owner' },
    { label: 'تحويلات المشتري', page: 'transfers', min: 'accountant' },
    { label: 'الفواتير المتداخلة', page: 'overlaps', min: 'accountant' },
    { label: 'محاولات التعديل', page: 'attempts', min: 'owner' },
    { label: 'مراجعة اليومية', page: 'daybook' },
  ] },
  { id: 'settings', label: 'الإعدادات', icon: 'gear', min: 'owner', tabs: [
    { label: 'الشركة والنسب', page: 'settings' },
    { label: 'المستخدمون', page: 'users' },
    { label: 'السنوات والأرشيف', page: 'years' },
    { label: 'جلب من البرنامج القديم', page: 'import' },
  ] },
];
/** بعد هذه الأقسام يأتي فاصل في القائمة (التعديلات والإعدادات تحته) */
export const SEPARATOR_BEFORE = 'edits';

const STATUS = {
  late: { label: 'متأخر', badge: 'bad', stripe: 'r' },
  watch: { label: 'متابعة', badge: 'warn', stripe: 'a' },
  ok: { label: 'منتظم', badge: 'good', stripe: 'g' },
} as const;

export function Dashboard({ me, go, openInvoice }: { me: { display_name: string; role: Role }; go: (section: string, tab?: number) => void; openInvoice: (farmerId: number, invoiceNo: number) => void }) {
  const [d, setD] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);
  useEffect(() => {
    api('/reports/dashboard?date=' + today()).then(setD).catch(() => {});
    api('/settings').then(setSettings).catch(() => {});
  }, []);
  if (!d) return <div className="empty">جارٍ التحميل…</div>;
  const max = Math.max(1, ...d.days.map((x: any) => x.gross));
  const firstName = me.display_name.split(' ')[0];
  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>مرحباً {firstName}</h1><p className="muted">ملخص حركة السوق اليوم{settings?.shop_title ? ' · ' + settings.shop_title : ''}</p></div>
        <div className="row">
          <button className="btn" onClick={() => go('print')}><Icon name="print" size={16} /> طباعة فاتورة</button>
          <button className="btn primary" onClick={() => go('daily', 0)}><Icon name="plus" size={16} /> بيع جديد <span style={{ opacity: 0.7, fontSize: 11 }}>F2</span></button>
        </div>
      </div>

      {!d.closed && d.invoices.length > 0 && (
        <div className="alert warn banner">
          <Icon name="alert" size={17} />
          <span>تنبيه: <b className="num">{d.invoices.length}</b> فاتورة اليوم لم تُرحّل بعد{d.lastClosing ? <> · آخر ترحيل: <span className="num">{d.lastClosing.date}</span></> : ''}</span>
          {me.role !== 'entry' && <button className="link" onClick={() => go('posting')}>ترحيل البيانات</button>}
        </div>
      )}

      <div className="grid g4">
        <Stat icon="daily" label="مبيعات اليوم" value={jd(d.today.gross)} unit="د.أ"
          sub={d.today.vsYesterday === null ? `${d.today.lines} سطر` : `${d.today.vsYesterday >= 0 ? '▲' : '▼'} ${Math.abs(d.today.vsYesterday)}% عن أمس`} subTone={d.today.vsYesterday !== null && d.today.vsYesterday < 0 ? 'bad' : 'acc'} />
        <Stat icon="calc" label="عمولة اليوم" value={jd(d.today.commission)} unit="د.أ" sub={`${d.today.invoices} فاتورة · ${d.today.lines} سطر`} subTone="good" />
        <Stat icon="wallet" label="ديون المشترين" value={jd(d.buyersDebt.total)} unit="د.أ" sub={`${d.buyersDebt.late} مشترٍ متأخر`} subTone="bad" />
        <Stat icon="leaf" label="مستحق للمزارعين" value={jd(d.farmersOwed.total)} unit="د.أ" sub={`${d.farmersOwed.count} مزارع لهم رصيد`} subTone="warn" />
      </div>

      <div className="grid" style={{ gridTemplateColumns: '1.55fr 1fr' }}>
        <div className="card">
          <div className="card-head"><h2>المبيعات آخر 14 يوماً</h2>
            <span className="badge acc">مقبوض اليوم <span className="num">{jd(d.payments.total)}</span></span>
            {me.role !== 'entry' && <a onClick={() => go('charts')}>النتائج</a>}</div>
          <div className="bars">
            {d.days.map((x: any, i: number) => (
              <div key={x.date} className={'b' + (i === d.days.length - 1 ? ' on' : '')} title={`${x.date}: ${jd(x.gross)}`}>
                <i style={{ height: `${(x.gross / max) * 100}%` }} /><span>{Number(x.date.slice(8))}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card" style={{ padding: 0 }}>
          <div className="card-head" style={{ padding: '14px 16px 0' }}><h2>فواتير اليوم</h2><a onClick={() => go('daily', 1)}>عرض الكل</a></div>
          {d.invoices.length === 0 && <div className="empty">لا توجد فواتير اليوم بعد</div>}
          {d.invoices.slice(0, 5).map((v: any) => (
            <div key={v.invoice_no + '/' + v.farmer_id} className="row click" style={{ alignItems: 'center', padding: '10px 16px', borderTop: '1px solid var(--border)', cursor: 'pointer' }}
              onClick={() => openInvoice(v.farmer_id, v.invoice_no)}>
              <span className="ref num">#{v.invoice_no}</span>
              <div style={{ flex: 1 }}><div style={{ fontWeight: 600, fontSize: 13.5 }}>{v.farmer_name}</div><div className="muted" style={{ fontSize: 12 }}>شحنة <span className="num">{v.shipment_no}</span> · {v.lines} سطر</div></div>
              <b className="num">{jd(v.gross)}</b>
              <span className={'badge ' + (d.closed ? 'good' : 'warn')}>{d.closed ? 'مرحّلة' : 'غير مرحّلة'}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="card" style={{ padding: 0 }}>
        <div className="card-head" style={{ padding: '14px 16px 0' }}><h2>مشترون يحتاجون متابعة</h2><a onClick={() => go('collection')}>كشف التحصيل</a></div>
        <table>
          <thead><tr><th style={{ width: 4, padding: 0 }}></th><th>الرقم</th><th>المشتري</th><th>المديونية</th><th>آخر دفعة</th><th>الحالة</th></tr></thead>
          <tbody>
            {d.followUp.length === 0 && <tr><td colSpan={6} className="empty">لا توجد ديون مستحقة</td></tr>}
            {d.followUp.map((b: any) => {
              const s = STATUS[b.status as keyof typeof STATUS];
              return (
                <tr key={b.id} className="click" onClick={() => go('buyers', 0)}>
                  <td className={'stripe ' + s.stripe}><i /></td>
                  <td className="ref num">{b.id}</td>
                  <td><div className="person"><Avatar name={b.name} id={b.id} sm />{b.name}</div></td>
                  <td className="n" style={{ fontWeight: 600 }}>{jd(b.debt)} د.أ</td>
                  <td>{b.days_since === null ? 'لم يدفع' : b.days_since === 0 ? 'اليوم' : <><span className="num">{b.days_since}</span> يوم</>}</td>
                  <td><span className={'badge ' + s.badge}>{s.label}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
