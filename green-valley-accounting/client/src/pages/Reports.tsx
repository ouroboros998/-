import { useEffect, useMemo, useState } from 'react';
import { api, jd, qn, today } from '../api';
import { DateRange, PartyPicker, Stat } from '../components';

const yearStart = () => today().slice(0, 4) + '-01-01';

/** كشف حساب مشتري أو مزارع: حركات مرتبة مع رصيد متراكم */
export function Statement({ kind, initial }: { kind: 'buyer' | 'farmer'; initial?: any }) {
  const [party, setParty] = useState<any>(initial ?? null);
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(today());
  const [data, setData] = useState<any>(null);
  useEffect(() => { setParty(initial ?? null); }, [initial]);
  useEffect(() => {
    if (!party) { setData(null); return; }
    api(`/reports/${kind}/${party.id}?from=${from}&to=${to}`).then(setData);
  }, [party, from, to, kind]);

  const rows = useMemo(() => {
    if (!data) return [];
    const out: any[] = [];
    if (kind === 'buyer') {
      for (const l of data.lines) out.push({ date: l.date, id: 's' + l.id, desc: `${l.item_name} — ${qn(l.qty || l.qty_info)}${l.weight ? ' / ' + qn(l.weight) + ' كغم' : ''} × ${jd(l.price)}`, debit: l.buyerPrice, credit: 0 });
      for (const p of data.payments) out.push({ date: p.date, id: 'p' + p.id, desc: p.method === 'cheque' ? 'دفعة بشيك ' + (p.ref_no ?? '') : (p.note || 'دفعة'), debit: 0, credit: p.amount });
    } else {
      for (const l of data.lines) out.push({ date: l.date, id: 's' + l.id, desc: `فاتورة ${l.invoice_no ?? ''} — ${l.item_name} ${qn(l.qty || l.qty_info)} × ${jd(l.price)}`, debit: 0, credit: l.netToFarmer });
      for (const p of data.payouts) out.push({ date: p.date, id: 'o' + p.id, desc: 'سحب' + (p.received_by ? ' — استلم ' + p.received_by : ''), debit: p.amount, credit: 0 });
    }
    out.sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)));
    let bal = 0;
    for (const r of out) { bal += kind === 'buyer' ? r.debit - r.credit : r.credit - r.debit; r.balance = bal; }
    return out;
  }, [data, kind]);

  const title = kind === 'buyer' ? 'كشف حساب مشتري' : 'كشف حساب مزارع';
  const totalLabel = kind === 'buyer' ? 'المديونية' : 'الاستحقاق';
  const total = data ? (kind === 'buyer' ? data.debt : data.entitlement) : 0;

  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>{title}</h1></div>
        {data && <button className="btn no-print" onClick={() => window.print()}>طباعة</button>}
      </div>
      <div className="card no-print">
        <div className="row">
          <label className="f" style={{ flex: '2 1 260px' }}>{kind === 'buyer' ? 'المشتري' : 'المزارع'}
            <PartyPicker kind={kind === 'buyer' ? 'buyers' : 'farmers'} value={party} onChange={setParty} autoFocus placeholder="الاسم أو الرقم" />
          </label>
          <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
        </div>
      </div>
      {data && (
        <>
          <div className="print-only"><h2>{title}: {party.id} - {party.name} · من {from} إلى {to}</h2></div>
          <div className="grid g3">
            <Stat label={kind === 'buyer' ? 'مجموع المشتريات' : 'مجموع الصافي'} value={jd(kind === 'buyer' ? data.totalPrice : data.totalNet)} />
            <Stat label={kind === 'buyer' ? 'مجموع المدفوع' : 'مجموع المسحوب'} value={jd(kind === 'buyer' ? data.totalPaid : data.totalOut)} />
            <Stat label={totalLabel} value={jd(total)} tone={total > 0 ? (kind === 'buyer' ? 'neg' : 'pos') : undefined} />
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>التاريخ</th><th>البيان</th><th className="n">مدين</th><th className="n">دائن</th><th className="n">الرصيد</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={5} className="empty">لا توجد حركات في هذه المدة</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id}><td className="num">{r.date}</td><td>{r.desc}</td>
                    <td className="n">{r.debit ? jd(r.debit) : ''}</td><td className="n">{r.credit ? jd(r.credit) : ''}</td><td className="n">{jd(r.balance)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="muted" style={{ fontSize: 13 }}>الكشف يشمل الحركات داخل المدة فقط. الرصيد الكامل يظهر في كشف التحصيل والاستحقاقات.</div>
        </>
      )}
      {!data && <div className="card empty">اختر {kind === 'buyer' ? 'المشتري' : 'المزارع'} لعرض الكشف</div>}
    </div>
  );
}

/** كشف التحصيل: مديونية كل المشترين */
export function Collection({ onOpen }: { onOpen: (b: any) => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [to, setTo] = useState(today());
  useEffect(() => { api('/reports/collection?to=' + to).then(setRows); }, [to]);
  const shown = rows.filter((r) => !q || r.name.includes(q) || String(r.id) === q);
  const total = shown.reduce((s, r) => s + r.debt, 0);
  return (
    <div className="stack">
      <div className="page-head"><div><h1>كشف التحصيل</h1><div className="muted">مديونية المشترين حتى تاريخ {to}</div></div>
        <button className="btn no-print" onClick={() => window.print()}>طباعة</button></div>
      <div className="row no-print">
        <label className="f" style={{ width: 240 }}>بحث<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم أو الرقم" /></label>
        <label className="f">حتى تاريخ<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="grid g3"><Stat label="عدد المشترين المدينين" value={shown.length} /><Stat label="إجمالي المديونية" value={jd(total)} tone="neg" /></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th className="n">الرقم</th><th>المشتري</th><th className="n">المديونية</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="click" onClick={() => onOpen(r)}><td className="n">{r.id}</td><td>{r.name}</td><td className={'n ' + (r.debt < 0 ? 'pos' : '')}>{jd(r.debt)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={2}>المجموع</td><td className="n">{jd(total)}</td></tr></tfoot>
        </table>
      </div>
    </div>
  );
}

/** استحقاقات المزارعين */
export function Entitlements({ onOpen }: { onOpen: (f: any) => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => { api('/reports/entitlements').then(setRows); }, []);
  const shown = rows.filter((r) => !q || r.name.includes(q) || String(r.id) === q);
  const total = shown.reduce((s, r) => s + r.entitlement, 0);
  return (
    <div className="stack">
      <div className="page-head"><div><h1>استحقاقات المزارعين</h1><div className="muted">صافي المبيعات ناقص السحوبات</div></div>
        <button className="btn no-print" onClick={() => window.print()}>طباعة</button></div>
      <div className="row no-print"><label className="f" style={{ width: 240 }}>بحث<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم أو الرقم" /></label></div>
      <div className="grid g3"><Stat label="عدد المزارعين" value={shown.length} /><Stat label="إجمالي المستحق للمزارعين" value={jd(total)} tone="pos" /></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th className="n">الرقم</th><th>المزارع</th><th className="n">المستحق</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="click" onClick={() => onOpen(r)}><td className="n">{r.id}</td><td>{r.name}</td><td className={'n ' + (r.entitlement < 0 ? 'neg' : '')}>{jd(r.entitlement)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={2}>المجموع</td><td className="n">{jd(total)}</td></tr></tfoot>
        </table>
      </div>
    </div>
  );
}

/** النتائج: الأرباح والضريبة لمدة */
export function Results() {
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(today());
  const [d, setD] = useState<any>(null);
  useEffect(() => { api(`/reports/results?from=${from}&to=${to}`).then(setD); }, [from, to]);
  return (
    <div className="stack">
      <div className="page-head"><div><h1>النتائج</h1><div className="muted">إيراد المحل من العمولة والرسوم، والضريبة المستحقة</div></div>
        <button className="btn no-print" onClick={() => window.print()}>طباعة</button></div>
      <div className="row no-print"><DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} /></div>
      {d && (
        <>
          <div className="grid g4">
            <Stat label="إجمالي المبيعات (الخام)" value={jd(d.gross)} />
            <Stat label="العمولة (الكمسيون)" value={jd(d.commission)} tone="pos" />
            <Stat label="رسوم المشترين" value={jd(d.buyerFee)} tone="pos" />
            <Stat label="ضريبة المبيعات على العمولة" value={jd(d.taxAmount)} />
          </div>
          <div className="grid g4">
            <Stat label="العتالة" value={jd(d.porterage)} />
            <Stat label="رسوم المستورد" value={jd(d.importFee)} />
            <Stat label="صافي المزارعين" value={jd(d.netToFarmer)} />
            <Stat label="عدد سطور البيع" value={d.lineCount.toLocaleString('en-US')} />
          </div>
          <div className="card">
            <h2>إيراد المحل للمدة</h2>
            <div className="num" style={{ fontSize: 28, fontWeight: 700 }}>{jd(d.commission + d.buyerFee + d.porterage + d.sellerFee)}</div>
            <div className="muted">العمولة + رسوم المشترين + العتالة + رسوم الباعة</div>
          </div>
        </>
      )}
    </div>
  );
}

/** فواتير المزارعين لمدة */
export function Invoices({ onOpen }: { onOpen: (farmerId: number, invoiceNo: number) => void }) {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { api(`/invoices?from=${from}&to=${to}`).then(setRows); }, [from, to]);
  return (
    <div className="stack">
      <div className="page-head"><div><h1>فواتير المزارعين</h1></div></div>
      <div className="row"><DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} /></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th className="n">رقم الفاتورة</th><th>المزارع</th><th className="n">الشحنة</th><th>التاريخ</th><th className="n">السطور</th><th className="n">الخام</th><th className="n">الصافي</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="empty">لا توجد فواتير في هذه المدة</td></tr>}
            {rows.map((r) => (
              <tr key={r.invoice_no + '/' + r.farmer_id} className="click" onClick={() => onOpen(r.farmer_id, r.invoice_no)}>
                <td className="n">{r.invoice_no}</td><td>{r.farmer_id} - {r.farmer_name}</td><td className="n">{r.shipment_no}</td><td className="num">{r.date}</td>
                <td className="n">{r.lines}</td><td className="n">{jd(r.gross)}</td><td className="n pos">{jd(r.net)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** فاتورة مزارع قابلة للطباعة */
export function InvoiceView({ farmerId, invoiceNo, onBack }: { farmerId: number; invoiceNo: number; onBack: () => void }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => { api(`/reports/invoice/${farmerId}/${invoiceNo}`).then(setD); }, [farmerId, invoiceNo]);
  if (!d) return <div className="card empty">جارٍ التحميل…</div>;
  const s = d.settings, t = d.totals;
  return (
    <div className="stack">
      <div className="row no-print"><button className="btn" onClick={onBack}>رجوع</button><span className="spacer" /><button className="btn primary" onClick={() => window.print()}>طباعة الفاتورة</button></div>
      <div className="card">
        <div style={{ textAlign: 'center', borderBottom: '2px solid var(--border)', paddingBottom: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{s.shop_title}</div>
          <div className="muted">{s.business_type} — {s.market_place}</div>
          <div className="muted num" style={{ textAlign: 'center' }}>{[s.phone1, s.phone2, s.office_phone].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div><b>فاتورة مزارع رقم <span className="num">{d.invoice_no}</span></b></div>
          <div>المزارع: <b>{d.farmer?.id} - {d.farmer?.name}</b></div>
          <div>الشحنة: <b className="num">{d.shipment_no}</b></div>
          <div>التاريخ: <b className="num">{d.date}</b></div>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>المشتري</th><th>الصنف</th><th className="n">العدد</th><th className="n">الوزن</th><th className="n">السعر</th><th className="n">المبلغ</th></tr></thead>
            <tbody>
              {d.lines.map((l: any) => (
                <tr key={l.id}><td>{l.buyer_name}</td><td>{l.item_name}</td><td className="n">{qn(l.qty || l.qty_info)}</td><td className="n">{qn(l.weight)}</td><td className="n">{jd(l.price)}</td><td className="n">{jd(l.gross)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <table style={{ maxWidth: 380, marginTop: 12, marginInlineStart: 'auto' }}>
          <tbody>
            <tr><td>المجموع الخام</td><td className="n">{jd(t.gross)}</td></tr>
            <tr><td>العمولة ({(d.farmer?.commission_rate * 100).toFixed(0)}%)</td><td className="n">− {jd(t.commission)}</td></tr>
            <tr><td>ضريبة على العمولة</td><td className="n">− {jd(t.taxAmount)}</td></tr>
            <tr><td>العتالة ({qn(t.boxes)} عبوة)</td><td className="n">− {jd(t.porterage)}</td></tr>
            {t.sellerFee > 0 && <tr><td>رسوم بائع</td><td className="n">− {jd(t.sellerFee)}</td></tr>}
            {t.wages + t.wages2 > 0 && <tr><td>الأجور</td><td className="n">− {jd(t.wages + t.wages2)}</td></tr>}
            {t.importFee > 0 && <tr><td>رسوم مستورد</td><td className="n">+ {jd(t.importFee)}</td></tr>}
            <tr><td><b>الصافي للمزارع</b></td><td className="n"><b>{jd(t.netToFarmer)}</b></td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
