import { useEffect, useMemo, useState } from 'react';
import { api, jd, qn, today, yearStart, printAs } from '../api';
import { DateRange, PartyPicker, Stat } from '../components';
import { amountInWords } from '../../../shared/src/words.ts';

/** ترويسة الشركة على الورق المطبوع */
export function PrintHead({ settings, title, sub }: { settings: any; title: string; sub?: string }) {
  if (!settings) return null;
  return (
    <div className="print-only print-head">
      <div className="t">{settings.shop_title}</div>
      <div>{[settings.business_type, settings.market_place].filter(Boolean).join(' — ')}</div>
      <div className="num" style={{ textAlign: 'center' }}>{[settings.phone1, settings.phone2, settings.office_phone].filter(Boolean).join(' · ')}</div>
      {settings.print_header && <div>{settings.print_header}</div>}
      <div style={{ marginTop: 6, fontWeight: 700 }}>{title}</div>
      {sub && <div>{sub}</div>}
    </div>
  );
}

/** زرّا الطباعة: A4 وA5، الافتراضي من الإعدادات أولاً */
export function PrintButtons({ settings }: { settings: any }) {
  const def: 'A4' | 'A5' = settings?.paper_size === 'A5' ? 'A5' : 'A4';
  const other = def === 'A4' ? 'A5' : 'A4';
  return (
    <div className="row no-print" style={{ gap: 6 }}>
      <button className="btn primary" onClick={() => printAs(def)}>طباعة {def}</button>
      <button className="btn" onClick={() => printAs(other)}>{other}</button>
    </div>
  );
}

/** كشف حساب مشتري أو مزارع: رصيد مدوّر ثم الحركات برصيد متراكم */
export function Statement({ kind, initial, settings }: { kind: 'buyer' | 'farmer'; initial?: any; settings: any }) {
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
      for (const l of data.lines) {
        if (l.unloaded && !l.price) continue; // التفريغ بلا أثر مالي
        out.push({ date: l.date, id: 's' + l.id, desc: `فاتورة ${l.invoice_no ?? ''} — ${l.item_name} ${qn(l.qty || l.qty_info)} × ${jd(l.price)}`, debit: 0, credit: l.netToFarmer });
      }
      for (const p of data.payouts) out.push({ date: p.date, id: 'o' + p.id, desc: 'سحب' + (p.received_by ? ' — استلم ' + p.received_by : ''), debit: p.amount, credit: 0 });
    }
    out.sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)));
    let bal = data.opening ?? 0;
    for (const r of out) { bal += kind === 'buyer' ? r.debit - r.credit : r.credit - r.debit; r.balance = bal; }
    return out;
  }, [data, kind]);

  const title = kind === 'buyer' ? 'كشف حساب مشترٍ' : 'كشف حساب مزارع';
  const totalLabel = kind === 'buyer' ? 'المديونية' : 'الاستحقاق';
  const total = data ? (kind === 'buyer' ? data.debt : data.entitlement) : 0;

  return (
    <div className="stack">
      <div className="page-head no-print">
        <div><h1>{title}</h1></div>
        {data && <PrintButtons settings={settings} />}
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
          <PrintHead settings={settings} title={`${title}: ${party.id} - ${party.name}`} sub={`من ${from} إلى ${to}`} />
          <div className="grid g4">
            <Stat label="رصيد سابق" value={jd(data.opening)} />
            <Stat label={kind === 'buyer' ? 'مشتريات المدة' : 'صافي المدة'} value={jd(kind === 'buyer' ? data.totalPrice : data.totalNet)} />
            <Stat label={kind === 'buyer' ? 'المدفوع في المدة' : 'المسحوب في المدة'} value={jd(kind === 'buyer' ? data.totalPaid : data.totalOut)} />
            <Stat label={totalLabel} value={jd(total)} tone={total > 0 ? (kind === 'buyer' ? 'neg' : 'pos') : undefined} />
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>التاريخ</th><th>البيان</th><th className="n">مدين</th><th className="n">دائن</th><th className="n">الرصيد</th></tr></thead>
              <tbody>
                <tr><td className="num">{from}</td><td>رصيد سابق</td><td></td><td></td><td className="n">{jd(data.opening)}</td></tr>
                {rows.map((r) => (
                  <tr key={r.id}><td className="num">{r.date}</td><td>{r.desc}</td>
                    <td className="n">{r.debit ? jd(r.debit) : ''}</td><td className="n">{r.credit ? jd(r.credit) : ''}</td><td className="n">{jd(r.balance)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={4}>{totalLabel} حتى {to}</td><td className="n">{jd(total)}</td></tr></tfoot>
            </table>
          </div>
        </>
      )}
      {!data && <div className="card empty">اختر {kind === 'buyer' ? 'المشتري' : 'المزارع'} لعرض الكشف</div>}
    </div>
  );
}

/** كشف التحصيل: مديونية كل المشترين */
export function Collection({ onOpen, settings }: { onOpen: (b: any) => void; settings: any }) {
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [to, setTo] = useState(today());
  const [external, setExternal] = useState(true);
  useEffect(() => { api(`/reports/collection?to=${to}${external ? '&external=1' : ''}`).then(setRows); }, [to, external]);
  const shown = rows.filter((r) => !q || r.name.includes(q) || String(r.id) === q);
  const total = shown.reduce((s, r) => s + r.debt, 0);
  return (
    <div className="stack">
      <div className="page-head no-print"><div><h1>كشف التحصيل</h1><div className="muted">مديونية المشترين حتى تاريخ {to}</div></div>
        <PrintButtons settings={settings} /></div>
      <div className="row no-print">
        <label className="f" style={{ width: 240 }}>بحث<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم أو الرقم" /></label>
        <label className="f">حتى تاريخ<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="seg">
          <button className={external ? 'on' : ''} onClick={() => setExternal(true)}>خارجي</button>
          <button className={!external ? 'on' : ''} onClick={() => setExternal(false)}>الكل</button>
        </div>
      </div>
      <PrintHead settings={settings} title="كشف التحصيل" sub={`حتى ${to}`} />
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
export function Entitlements({ onOpen, settings }: { onOpen: (f: any) => void; settings: any }) {
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => { api('/reports/entitlements').then(setRows); }, []);
  const shown = rows.filter((r) => !q || r.name.includes(q) || String(r.id) === q);
  const total = shown.reduce((s, r) => s + r.entitlement, 0);
  return (
    <div className="stack">
      <div className="page-head no-print"><div><h1>استحقاقات المزارعين</h1><div className="muted">صافي المبيعات ناقص السحوبات</div></div>
        <PrintButtons settings={settings} /></div>
      <div className="row no-print"><label className="f" style={{ width: 240 }}>بحث<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم أو الرقم" /></label></div>
      <PrintHead settings={settings} title="استحقاقات المزارعين" sub={`حتى ${today()}`} />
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

/** النتائج: إيراد المحل والضريبة والمصاريف لمدة */
export function Results({ settings }: { settings: any }) {
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(today());
  const [d, setD] = useState<any>(null);
  useEffect(() => { api(`/reports/results?from=${from}&to=${to}`).then(setD); }, [from, to]);
  const income = d ? d.commission + d.buyerFee + d.porterage + d.sellerFee : 0;
  return (
    <div className="stack">
      <div className="page-head no-print"><div><h1>النتائج</h1><div className="muted">إيراد المحل والضريبة والمصاريف</div></div>
        <PrintButtons settings={settings} /></div>
      <div className="row no-print"><DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} /></div>
      <PrintHead settings={settings} title="النتائج" sub={`من ${from} إلى ${to}`} />
      {d && (
        <>
          <div className="grid g4">
            <Stat label="إجمالي المبيعات (الخام)" value={jd(d.gross)} />
            <Stat label="العمولة (الكمسيون)" value={jd(d.commission)} tone="pos" />
            <Stat label="رسوم المشترين" value={jd(d.buyerFee)} tone="pos" />
            <Stat label="العتالة" value={jd(d.porterage)} />
          </div>
          <div className="grid g4">
            <Stat label="ضريبة المبيعات المستحقة" value={jd(d.taxAmount)} />
            <Stat label="الضريبة المدفوعة" value={jd(d.taxPaid)} />
            <Stat label="رسوم المستورد" value={jd(d.importFee)} />
            <Stat label="صافي المزارعين" value={jd(d.netToFarmer)} />
          </div>
          <div className="table-wrap">
            <table>
              <tbody>
                <tr><td>إيراد المحل (العمولة + الرسوم + العتالة)</td><td className="n">{jd(income)}</td></tr>
                <tr><td>المصاريف</td><td className="n">− {jd(d.expenses)}</td></tr>
                <tr><td><b>صافي الربح</b></td><td className="n"><b>{jd(income - d.expenses)}</b></td></tr>
                <tr><td>ضريبة باقية للدفع</td><td className="n">{jd(d.taxAmount - d.taxPaid)}</td></tr>
                <tr><td>عدد سطور البيع</td><td className="n">{d.lineCount.toLocaleString('en-US')}</td></tr>
              </tbody>
            </table>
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

/** فاتورة مزارع قابلة للطباعة على A4 أو A5 */
export function InvoiceView({ farmerId, invoiceNo, onBack, batch }: { farmerId: number; invoiceNo: number; onBack: () => void; batch?: boolean }) {
  const [d, setD] = useState<any>(null);
  useEffect(() => { api(`/reports/invoice/${farmerId}/${invoiceNo}`).then(setD); }, [farmerId, invoiceNo]);
  if (!d) return <div className="card empty">جارٍ التحميل…</div>;
  const s = d.settings, t = d.totals;
  const sold = d.lines.filter((l: any) => !(l.unloaded && !l.price));
  const unloaded = d.lines.filter((l: any) => l.unloaded && !l.price);
  return (
    <div className="stack">
      {!batch && <div className="row no-print"><button className="btn" onClick={onBack}>رجوع</button><span className="spacer" /><PrintButtons settings={s} /></div>}
      <div className="card">
        <div className="print-head" style={{ display: 'block' }}>
          <div className="t">{s.shop_title}</div>
          <div className="muted">{[s.business_type, s.market_place].filter(Boolean).join(' — ')}</div>
          <div className="muted num" style={{ textAlign: 'center' }}>{[s.phone1, s.phone2, s.office_phone].filter(Boolean).join(' · ')}</div>
          {s.print_header && <div className="muted">{s.print_header}</div>}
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
              {sold.map((l: any) => (
                <tr key={l.id}><td>{l.buyer_name}</td><td>{l.item_name}</td><td className="n">{qn(l.qty || l.qty_info)}</td><td className="n">{qn(l.weight)}</td><td className="n">{jd(l.price)}</td><td className="n">{jd(l.gross)}</td></tr>
              ))}
              {unloaded.map((l: any) => (
                <tr key={l.id}><td>تفريغ</td><td>{l.item_name}</td><td className="n">{qn(l.unloaded)}</td><td></td><td></td><td></td></tr>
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
            {t.sellerFee > 0 && <tr><td>رسوم البلدية</td><td className="n">− {jd(t.sellerFee)}</td></tr>}
            {t.wages + t.wages2 > 0 && <tr><td>الأجور</td><td className="n">− {jd(t.wages + t.wages2)}</td></tr>}
            {t.importFee > 0 && <tr><td>رسوم مستورد</td><td className="n">+ {jd(t.importFee)}</td></tr>}
            <tr><td><b>الصافي للمزارع</b></td><td className="n"><b>{jd(t.netToFarmer)}</b></td></tr>
          </tbody>
        </table>
        <div style={{ marginTop: 10, fontWeight: 600 }}>{amountInWords(t.netToFarmer)}</div>
      </div>
    </div>
  );
}
