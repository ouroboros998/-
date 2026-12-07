import { useEffect, useMemo, useState } from 'react';
import { api, jd, qn, today } from '../api';
import { PartyPicker, useToast } from '../components';
import { Icon } from '../icons';

const FIELD_LABEL: Record<string, string> = {
  buyer_id: 'رقم المشتري', farmer_id: 'رقم المزارع', employee_id: 'رقم الموظف', item_name: 'الصنف', qty: 'العدد', qty_info: 'العبوات', unloaded: 'تفريغ',
  weight: 'الوزن', price: 'السعر', wages: 'أجور', wages2: 'متفرقة', date: 'التاريخ', shipment_no: 'الشحنة', invoice_no: 'الفاتورة', note: 'ملاحظة',
  amount: 'المبلغ', method: 'الطريقة', ref_no: 'رقم الشيك', received_by: 'المستلم', delivered_by: 'المسلّم', car_no: 'رقم السيارة',
  support: 'دعم', refund: 'مسترد', voucher_no: 'رقم السند', support_receiver: 'مستلم الدعم', refund_receiver: 'دافع المسترد',
  name: 'البيان', kind: 'النوع', number: 'رقم الشيك', cash_date: 'تاريخ الصرف',
};
const TYPES = [
  { id: 'sales', label: 'البيع' }, { id: 'payments', label: 'القبض' }, { id: 'payouts', label: 'صرف المزارعين' }, { id: 'intake', label: 'التثبيت' },
  { id: 'crates', label: 'الخشب' }, { id: 'subsidies', label: 'الدعم' }, { id: 'expenses', label: 'المصاريف' }, { id: 'employees', label: 'الموظفون' },
  { id: 'cash', label: 'الصندوق' }, { id: 'cheques', label: 'الشيكات' },
];
const hasFarmer = (t: string) => ['sales', 'payouts', 'intake', 'subsidies'].includes(t);
const hasBuyer = (t: string) => ['sales', 'payments', 'crates'].includes(t);

/** لوحة التعديلات: بحث بالفاتورة أو المزارع أو المشتري أو الفترة، وتعديل أي حركة مع حفظ القيم القديمة */
export function EditsPanel() {
  const toast = useToast();
  const [type, setType] = useState('sales');
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [invoice, setInvoice] = useState('');
  const [farmer, setFarmer] = useState<any>(null);
  const [buyer, setBuyer] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [sel, setSel] = useState<any>(null);
  const [form, setForm] = useState<Record<string, any>>({});
  const [hist, setHist] = useState<any[]>([]);
  const [transferTo, setTransferTo] = useState<any>(null);

  useEffect(() => { api('/edits/types').then((t: any[]) => setFields(Object.fromEntries(t.map((x) => [x.id, x.fields])))); }, []);
  const search = () => {
    const q = new URLSearchParams({ type, from, to });
    if (invoice) q.set('invoice', invoice);
    if (farmer && hasFarmer(type)) q.set('farmer_id', String(farmer.id));
    if (buyer && hasBuyer(type)) q.set('buyer_id', String(buyer.id));
    api('/edits/search?' + q).then((r: any[]) => { setRows(r); setSel(null); }).catch((e) => toast.err(e.message));
  };
  useEffect(search, [type]);

  const pick = (r: any) => {
    setSel(r); setTransferTo(null);
    setForm(Object.fromEntries((fields[type] ?? []).map((k) => [k, r[k] ?? ''])));
    api(`/edits/history/${type}/${r.id}`).then(setHist);
  };
  const save = async () => {
    const body: any = {};
    for (const k of fields[type] ?? []) {
      const v = form[k];
      body[k] = typeof sel[k] === 'number' && v !== '' && v !== null ? Number(v) : v;
    }
    try { await api(`/edits/${type}/${sel.id}`, { method: 'PUT', body }); toast.ok('انحفظ التعديل وانسجلت القيم القديمة'); search(); } catch (e: any) { toast.err(e.message); }
  };
  const del = async () => {
    if (!confirm('حذف هذا السطر نهائياً؟ رح ينسجل الحذف باسمك.')) return;
    try { await api(`/edits/${type}/${sel.id}`, { method: 'DELETE' }); toast.ok('انحذف'); search(); } catch (e: any) { toast.err(e.message); }
  };
  const transfer = async () => {
    if (!transferTo) return toast.err('اختر المشتري الجديد');
    try { await api('/edits/transfer', { method: 'POST', body: { sale_id: sel.id, to_buyer_id: transferTo.id } }); toast.ok(`انحوّل السطر لـ ${transferTo.name}`); search(); } catch (e: any) { toast.err(e.message); }
  };

  const total = useMemo(() => rows.reduce((s, r) => s + Number(r.gross ?? r.amount ?? r.qty ?? 0), 0), [rows]);
  const cols = colsFor(type);

  return (
    <div className="stack split-a edits">
      {toast.node}
      <div className="card filter-bar">
        <div className="seg wrap">{TYPES.map((t) => <button key={t.id} className={type === t.id ? 'on' : ''} onClick={() => setType(t.id)}>{t.label}</button>)}</div>
        <div className="filters">
          <label className="f">من<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="f">إلى<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          {type === 'sales' && <label className="f">رقم الفاتورة<input className="num" value={invoice} onChange={(e) => setInvoice(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && search()} /></label>}
          {hasFarmer(type) && <label className="f wide">المزارع<PartyPicker kind="farmers" value={farmer} onChange={setFarmer} placeholder="الكل" onEnter={search} /></label>}
          {hasBuyer(type) && <label className="f wide">المشتري<PartyPicker kind="buyers" value={buyer} onChange={setBuyer} placeholder="الكل" onEnter={search} /></label>}
          <button className="btn primary" onClick={search}><Icon name="search" size={15} /> بحث</button>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead><tr>{cols.map((c) => <th key={c.k} className={c.n ? 'n' : ''}>{c.l}</th>)}<th>آخر تعديل</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={cols.length + 1} className="empty">ما في حركات بهاي الشروط</td></tr>}
            {rows.map((r) => (
              <tr key={r.id} className={'click' + (sel?.id === r.id ? ' row-on' : '')} onClick={() => pick(r)}>
                {cols.map((c) => <td key={c.k} className={c.n ? 'n' : ''}>{c.f ? c.f(r) : r[c.k]}</td>)}
                <td>{r.edited ? <span className="badge warn" title={r.edited.at}>{r.edited.user_name ?? ''} · {String(r.edited.at).slice(5, 16)}</span> : ''}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && <tfoot><tr><td colSpan={cols.length + 1}>{rows.length} سطر · المجموع <b className="num">{jd(total)}</b></td></tr></tfoot>}
        </table>
      </div>

      <div className="card side-form">
        {!sel ? (
          <div className="muted" style={{ padding: 8 }}>
            <div className="form-title"><span className="step"><Icon name="edit" size={13} /></span>تعديل حركة</div>
            اختر سطر من الجدول عشان تعدّله أو تحذفه أو تشوف تعديلاته السابقة.
          </div>
        ) : (
          <>
            <div className="form-title"><span className="step"><Icon name="edit" size={13} /></span>تعديل سطر <span className="num muted">#{sel.id}</span></div>
            <div className="row">
              {(fields[type] ?? []).map((k) => (
                <label key={k} className="f">{FIELD_LABEL[k] ?? k}
                  <input className={typeof sel[k] === 'number' ? 'num' : ''} type={k.includes('date') ? 'date' : 'text'} value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                </label>
              ))}
              <button className="btn primary" onClick={save}>حفظ التعديل</button>
              {type === 'sales' && (
                <div className="inline-box" style={{ margin: 0, flexDirection: 'column', alignItems: 'stretch' }}>
                  <b><Icon name="swap" size={14} /> تحويل لمشترٍ ثاني</b>
                  <PartyPicker kind="buyers" value={transferTo} onChange={setTransferTo} placeholder="المشتري الجديد" onEnter={transfer} />
                  <button className="btn sm" onClick={transfer}>تحويل</button>
                </div>
              )}
              <button className="btn danger" onClick={del}>حذف السطر</button>
            </div>
            <div className="hist">
              <h3>تعديلات هذا السطر</h3>
              {hist.length === 0 && <div className="muted">ما انعدّل قبل.</div>}
              {hist.map((h) => <HistItem key={h.id} h={h} />)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** التغيير بكلام مفهوم: الحقل: القديم ← الجديد */
export function ChangeList({ r }: { r: any }) {
  const b = JSON.parse(r.before_json ?? 'null') ?? {}, a = JSON.parse(r.after_json ?? 'null') ?? {};
  if (r.action === 'delete') return <span className="muted">{Object.entries(b).filter(([k]) => ['date', 'amount', 'item_name', 'qty', 'price', 'buyer_id', 'farmer_id', 'invoice_no'].includes(k)).map(([k, v]) => `${FIELD_LABEL[k] ?? k} ${v}`).join(' · ')}</span>;
  const keys = Object.keys(a).filter((k) => !['buyer_fee_rate', 'attempt'].includes(k)).slice(0, 6);
  return <span className="chg-inline">{keys.map((k) => <span key={k}>{FIELD_LABEL[k] ?? k}: {r.action !== 'insert' && <><s className="num">{String(b[k] ?? '—')}</s> ← </>}<b className="num">{String(a[k] ?? '—')}</b></span>)}</span>;
}

function HistItem({ h }: { h: any }) {
  const b = JSON.parse(h.before_json ?? 'null') ?? {}, a = JSON.parse(h.after_json ?? 'null') ?? {};
  const keys = h.action === 'delete' ? [] : Object.keys(a).filter((k) => k !== 'buyer_fee_rate');
  const act = { update: 'تعديل', transfer: 'تحويل', delete: 'حذف', insert: 'إضافة' }[h.action as string] ?? h.action;
  return (
    <div className="hist-item">
      <div><b>{act}</b> · {h.user_name ?? '—'} <span className="muted num">{String(h.at).slice(0, 16)}</span></div>
      {keys.map((k) => <div key={k} className="chg">{FIELD_LABEL[k] ?? k}: <s className="num">{String(b[k] ?? '—')}</s> ← <b className="num">{String(a[k] ?? '—')}</b></div>)}
    </div>
  );
}

type Col = { k: string; l: string; n?: boolean; f?: (r: any) => any };
function colsFor(t: string): Col[] {
  const date: Col = { k: 'date', l: 'التاريخ', f: (r) => <span className="num">{r.date}</span> };
  switch (t) {
    case 'sales': return [date, { k: 'invoice_no', l: 'فاتورة', n: true }, { k: 'farmer_name', l: 'المزارع' }, { k: 'buyer_name', l: 'المشتري', f: (r) => <><span className="muted num">{r.buyer_id}</span> {r.buyer_name}</> },
      { k: 'item_name', l: 'الصنف' }, { k: 'qty', l: 'العدد', n: true, f: (r) => qn(r.qty || r.qty_info || r.unloaded) }, { k: 'weight', l: 'الوزن', n: true, f: (r) => qn(r.weight) },
      { k: 'price', l: 'السعر', n: true, f: (r) => (r.price ? jd(r.price) : '') }, { k: 'gross', l: 'المبلغ', n: true, f: (r) => <b>{r.gross ? jd(r.gross) : ''}</b> }];
    case 'payments': return [date, { k: 'buyer_name', l: 'المشتري', f: (r) => <><span className="muted num">{r.buyer_id}</span> {r.buyer_name}</> }, { k: 'method', l: 'الطريقة', f: (r) => (r.method === 'cheque' ? 'شيك' : r.method === 'opening' ? 'رصيد مدوّر' : 'نقد') }, { k: 'amount', l: 'المبلغ', n: true, f: (r) => <b>{jd(r.amount)}</b> }, { k: 'note', l: 'ملاحظة' }];
    case 'payouts': return [date, { k: 'farmer_name', l: 'المزارع', f: (r) => <><span className="muted num">{r.farmer_id}</span> {r.farmer_name}</> }, { k: 'received_by', l: 'المستلم' }, { k: 'delivered_by', l: 'المسلّم' }, { k: 'amount', l: 'المبلغ', n: true, f: (r) => <b>{jd(r.amount)}</b> }];
    case 'intake': return [date, { k: 'farmer_name', l: 'المزارع' }, { k: 'shipment_no', l: 'الشحنة', n: true }, { k: 'item_name', l: 'الصنف' }, { k: 'qty', l: 'العدد', n: true }, { k: 'car_no', l: 'السيارة' }];
    case 'crates': return [date, { k: 'buyer_name', l: 'المشتري' }, { k: 'item_name', l: 'الصنف' }, { k: 'qty', l: 'العدد', n: true }, { k: 'note', l: 'ملاحظة' }];
    case 'subsidies': return [date, { k: 'farmer_name', l: 'المزارع' }, { k: 'support', l: 'دعم', n: true, f: (r) => jd(r.support) }, { k: 'refund', l: 'مسترد', n: true, f: (r) => jd(r.refund) }, { k: 'voucher_no', l: 'سند' }];
    case 'expenses': return [date, { k: 'name', l: 'البيان' }, { k: 'amount', l: 'المبلغ', n: true, f: (r) => <b>{jd(r.amount)}</b> }, { k: 'note', l: 'ملاحظة' }];
    case 'employees': return [date, { k: 'employee_name', l: 'الموظف' }, { k: 'kind', l: 'النوع', f: (r) => ({ salary: 'راتب', advance: 'سلفة', payment: 'دفعة' } as any)[r.kind] ?? r.kind }, { k: 'amount', l: 'المبلغ', n: true, f: (r) => <b>{jd(r.amount)}</b> }];
    case 'cash': return [date, { k: 'kind', l: 'النوع' }, { k: 'amount', l: 'المبلغ', n: true, f: (r) => <b>{jd(r.amount)}</b> }, { k: 'note', l: 'ملاحظة' }];
    case 'cheques': return [date, { k: 'number', l: 'رقم الشيك', n: true }, { k: 'name', l: 'الاسم' }, { k: 'amount', l: 'المبلغ', n: true, f: (r) => <b>{jd(r.amount)}</b> }, { k: 'cash_date', l: 'انصرف' }];
    default: return [date];
  }
}

/** كشف التحويلات بين المشترين */
export function Transfers() {
  const [from, setFrom] = useState(today()); const [to, setTo] = useState(today());
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api(`/edits/transfers?from=${from}&to=${to}`).then(setRows); }, [from, to]);
  return (
    <div className="stack">
      <div className="card filter-bar"><div className="filters">
        <label className="f">من<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="f">إلى<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <span className="muted" style={{ alignSelf: 'center' }}>كل سطر بيع انتقل من مشترٍ لمشترٍ ثاني، مع اسم اللي حوّله ووقته</span>
      </div></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>وقت التحويل</th><th>من المشتري</th><th>إلى المشتري</th><th>الفاتورة</th><th>المزارع</th><th>الصنف</th><th className="n">العدد</th><th className="n">المبلغ</th><th>حوّله</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={9} className="empty">ما في تحويلات بهاي الفترة</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}><td className="num">{String(r.at).slice(0, 16)}</td><td><span className="muted num">{r.from_id}</span> {r.from_name}</td><td><span className="muted num">{r.to_id}</span> <b>{r.to_name}</b></td>
                <td className="num">{r.line?.invoice_no}</td><td>{r.line?.farmer_name}</td><td>{r.line?.item_name}</td><td className="n">{qn(r.line?.qty)}</td><td className="n">{r.line ? jd(r.line.gross) : ''}</td><td>{r.user_name}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** الفواتير المتداخلة بالبرنامج كله */
export function Overlaps({ onOpen }: { onOpen: (farmerId: number, invoiceNo: number) => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { api('/edits/overlaps').then(setRows); }, []);
  return (
    <div className="stack">
      {rows && <div className={'alert ' + (rows.length ? 'warn' : 'ok')}>{rows.length ? `${rows.length} رقم فاتورة مستعمل لأكثر من مزارع أو شحنة. افتح كل وحدة وصحّحها من لوحة التعديلات.` : 'ما في ولا فاتورة متداخلة بالبرنامج كله.'}</div>}
      <div className="table-wrap">
        <table>
          <thead><tr><th className="n">رقم الفاتورة</th><th>الأجزاء (مزارع · شحنة)</th><th>من</th><th>إلى</th><th className="n">السطور</th></tr></thead>
          <tbody>
            {rows?.length === 0 && <tr><td colSpan={5} className="empty">كل الفواتير سليمة</td></tr>}
            {rows?.map((r) => (
              <tr key={r.invoice_no}><td className="n"><b>{r.invoice_no}</b></td>
                <td>{r.parts.map((p: any) => <button key={p.farmer_id + '/' + p.shipment_no} className="ichip" style={{ marginInlineEnd: 6 }} onClick={() => onOpen(p.farmer_id, r.invoice_no)}>{p.farmer_name ?? p.farmer_id} · شحنة <span className="num">{p.shipment_no}</span></button>)}</td>
                <td className="num">{r.first_date}</td><td className="num">{r.last_date}</td><td className="n">{r.lines}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** محاولات التعديل: كلمات سر غلط وطلبات انرفضت */
export function Attempts() {
  const [from, setFrom] = useState(today()); const [to, setTo] = useState(today());
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api(`/edits/attempts?from=${from}&to=${to}`).then(setRows); }, [from, to]);
  const what = (r: any) => {
    const a = JSON.parse(r.after_json ?? '{}');
    if (a.attempt === 'login_failed') return `دخول بكلمة سر غلط (${a.username ?? ''})`;
    if (a.attempt === 'wrong_password') return a.action === 'close_year' ? 'كلمة سر غلط بالتفريغ السنوي' : `كلمة سر غلط بالترحيل ${a.date ?? ''}`;
    if (r.action === 'denied') return `محاولة بدون صلاحية: ${a.method} ${String(a.path ?? '').replace('/api/', '')}`;
    return r.action;
  };
  return (
    <div className="stack">
      <div className="card filter-bar"><div className="filters">
        <label className="f">من<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="f">إلى<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>الوقت</th><th>المستخدم</th><th>المحاولة</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={3} className="empty">ما في محاولات مرفوضة بهاي الفترة</td></tr>}
            {rows.map((r) => <tr key={r.id}><td className="num">{String(r.at).slice(0, 16)}</td><td>{r.user_name ?? '—'}</td><td>{what(r)}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
