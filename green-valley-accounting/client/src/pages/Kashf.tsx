import { useEffect, useMemo, useState } from 'react';
import { api, jd, qn, today, yearStart } from '../api';
import { PartyPicker, Stat } from '../components';
import { PrintHead, PrintButtons, InvoiceView } from './Reports';

/**
 * عارض موحّد لكل كشوفات البرنامج القديم: فلاتر بسطر واحد، أرقام فوق، جدول بيعبّي الشاشة بمجموع ثابت تحت، وطباعة A4/A5.
 */
type Filter = 'range' | 'asOf' | 'farmer' | 'buyer' | 'item' | 'shipment' | 'year' | { sel: string; label: string; options: [string, string][] };
export interface ReportDef { name: string; title: string; filters: Filter[]; params?: Record<string, string>; defaultFrom?: 'today' | 'year' | 'month'; hint?: string; twoCols?: boolean; chart?: boolean }

export const REPORTS: Record<string, ReportDef> = {
  prices: { name: 'prices', title: 'كشف الأسعار', filters: ['range', 'item'], hint: 'أقل وأعلى ومعدل سعر كل صنف باليوم' },
  pricesBuyer: { name: 'prices', title: 'كشف الأسعار حسب المشتري', filters: ['range', 'buyer', 'item'] },
  itemsDay: { name: 'items', title: 'مبيع اليوم حسب الصنف', filters: ['range'] },
  itemSummary: { name: 'items', title: 'ملخص الصنف', filters: ['range', 'farmer'], defaultFrom: 'month' },
  dailyResults: { name: 'results', title: 'النتائج اليومية', filters: ['range', { sel: 'scope', label: 'النوع', options: [['all', 'الكل'], ['market', 'داخل السوق'], ['import', 'المستورد'], ['low', 'الكمسيون المخفّض «3%»'], ['nolow', 'بدون «3%»']] }], defaultFrom: 'month' },
  tax: { name: 'tax', title: 'ضريبة المبيعات حسب اليوم', filters: ['range'], defaultFrom: 'month' },
  check: { name: 'check', title: 'فحص الميزان', filters: [], hint: 'مطابقة المجاميع بين الكشوف، زي «فحص ميزان» بالبرنامج القديم' },
  farmerTotals: { name: 'farmerTotals', title: 'كشف إجمالي مبيع المزارعين', filters: ['range', 'farmer'], defaultFrom: 'year' },
  farmersCum: { name: 'cumulative', title: 'كشف المزارعين التراكمي', filters: ['range'], params: { who: 'farmers' }, defaultFrom: 'month' },
  buyersCum: { name: 'cumulative', title: 'صفحة المشترين التراكمي', filters: ['range'], params: { who: 'buyers' }, defaultFrom: 'month' },
  payouts: { name: 'payouts', title: 'كشف سحب المزارع حسب التاريخ', filters: ['range', 'farmer'], defaultFrom: 'month' },
  shipments: { name: 'shipments', title: 'ملخص الشحنة', filters: ['range', 'farmer'], defaultFrom: 'month' },
  farms: { name: 'farms', title: 'الاستحقاقات حسب المزرعة', filters: [] },
  leftoverDetails: { name: 'leftoverDetails', title: 'تفاصيل البيات', filters: ['farmer', 'shipment', 'item'], hint: 'كل حركة على الصنف يوم بيوم مع الباقي، لتصيّد الأخطاء بسرعة' },
  oversold: { name: 'oversold', title: 'كشف السالب', filters: [] },
  intakeShop: { name: 'intake', title: 'كشف تثبيت البضاعة للمحل', filters: ['range'], params: { for: 'shop' } },
  intakeMunicipality: { name: 'intake', title: 'كشف تثبيت البضاعة للبلدية', filters: ['range'], params: { for: 'municipality' } },
  crates: { name: 'crates', title: 'كشف تحصيل الخشب', filters: [] },
  cheques: { name: 'cheques', title: 'كشف الشيكات', filters: ['range'], defaultFrom: 'year' },
  lastPayment: { name: 'collectionLast', title: 'كشف التحصيل حسب آخر دفعة', filters: ['asOf', { sel: 'side', label: 'الكشف', options: [['', 'الكل'], ['external', 'خارجي'], ['internal', 'داخلي']] }], params: { kind: 'payment' } },
  lastPurchase: { name: 'collectionLast', title: 'كشف التحصيل حسب آخر شروة', filters: ['asOf', { sel: 'side', label: 'الكشف', options: [['', 'الكل'], ['external', 'خارجي'], ['internal', 'داخلي']] }], params: { kind: 'purchase' } },
  collection2: { name: 'collectionLast', title: 'كشف التحصيل بعمودين', filters: ['asOf', { sel: 'side', label: 'الكشف', options: [['', 'الكل'], ['external', 'خارجي'], ['internal', 'داخلي']] }], params: { kind: 'payment' }, twoCols: true },
  entitlements2: { name: 'cumulative', title: 'استحقاقات المزارعين بعمودين', filters: ['range'], params: { who: 'farmers' }, defaultFrom: 'year', twoCols: true },
  importCars: { name: 'importCars', title: 'كشف مجاميع ترقيم السيارات', filters: ['range'], defaultFrom: 'month' },
  importTotal: { name: 'importTotals', title: 'فاتورة المستورد الإجمالية', filters: ['range'], params: { by: 'item' }, defaultFrom: 'month' },
  importDays: { name: 'importTotals', title: 'مبيع المستورد (مجاميع الأيام)', filters: ['range'], params: { by: 'day' }, defaultFrom: 'month' },
  cashBalance: { name: 'cashBalance', title: 'الميزان وخلاصة الصندوق', filters: ['range'], defaultFrom: 'month' },
  budget: { name: 'budget', title: 'الميزانية العامة للصندوق', filters: ['asOf'] },
  chartIncome: { name: 'charts', title: 'مخطط العمولة والعتالة الشهري', filters: ['year'], params: { kind: 'income' }, chart: true },
  chartGross: { name: 'charts', title: 'مخطط الخام والصافي', filters: ['year'], params: { kind: 'gross' }, chart: true },
  chartSubsidy: { name: 'charts', title: 'مخطط الدعم والمسترد', filters: ['year'], params: { kind: 'subsidy' }, chart: true },
  subsidyCum: { name: 'subsidyCumulative', title: 'كشف الدعم التراكمي', filters: ['range'], defaultFrom: 'year' },
  employees: { name: 'employees', title: 'كشف تقاضي الموظفين', filters: ['range'], defaultFrom: 'month' },
  salesDetail: { name: 'salesDetail', title: 'فاتورة البيع حسب الصنف والبائع', filters: ['range', 'farmer', 'buyer', 'item'] },
  paidInvoices: { name: 'paidInvoices', title: 'فواتير مصروفة', filters: ['range'], defaultFrom: 'month' },
};

const startOf = (d?: ReportDef['defaultFrom']) => (d === 'year' ? yearStart() : d === 'month' ? today().slice(0, 8) + '01' : today());

export function ReportPage({ id, settings, date }: { id: string; settings: any; date?: string }) {
  const def = REPORTS[id];
  const [from, setFrom] = useState(date ?? startOf(def.defaultFrom));
  const [to, setTo] = useState(date ?? today());
  const [farmer, setFarmer] = useState<any>(null);
  const [buyer, setBuyer] = useState<any>(null);
  const [item, setItem] = useState<any>(null);
  const [shipment, setShipment] = useState('');
  const [year, setYear] = useState(today().slice(0, 4));
  const [sel, setSel] = useState<Record<string, string>>({});
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');

  const has = (f: string) => def.filters.includes(f as Filter);
  const query = useMemo(() => {
    const p = new URLSearchParams(def.params ?? {});
    if (has('range')) { p.set('from', from); p.set('to', to); }
    if (has('asOf')) p.set('to', to);
    if (farmer) p.set('farmer_id', String(farmer.id));
    if (buyer) p.set('buyer_id', String(buyer.id));
    if (item) p.set('item', item.name);
    if (shipment) p.set('shipment_no', shipment);
    if (has('year')) p.set('year', year);
    for (const [k, v] of Object.entries(sel)) if (v) p.set(k, v);
    return p.toString();
  }, [from, to, farmer, buyer, item, shipment, year, sel, id]);
  useEffect(() => { setErr(''); api(`/r/${def.name}?${query}`).then(setData).catch((e) => { setData(null); setErr(e.message); }); }, [query]);

  const st = settings ?? data?.settings;
  const sub = has('range') ? `من ${from} إلى ${to}` : has('asOf') ? `حتى ${to}` : has('year') ? `سنة ${year}` : undefined;
  const fmt = (c: any, v: any) => (v === null || v === undefined || v === '' ? '' : c.t === 'money' ? jd(v) : c.t === 'num' ? (typeof v === 'number' ? qn(v) || '0' : v) : v);
  return (
    <div className="stack">
      <div className="card filter-bar no-print">
        <div className="filters">
          {has('range') && <><label className="f">من<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="f">إلى<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></>}
          {has('asOf') && <label className="f">حتى تاريخ<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>}
          {has('year') && <label className="f">السنة<input className="num" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>}
          {has('farmer') && <label className="f wide">المزارع<PartyPicker kind="farmers" value={farmer} onChange={setFarmer} placeholder="الكل" /></label>}
          {has('shipment') && <label className="f">الشحنة<input className="num" value={shipment} onChange={(e) => setShipment(e.target.value.replace(/\D/g, ''))} /></label>}
          {has('buyer') && <label className="f wide">المشتري<PartyPicker kind="buyers" value={buyer} onChange={setBuyer} placeholder="الكل" /></label>}
          {has('item') && <label className="f">الصنف<PartyPicker kind="items" value={item} onChange={setItem} placeholder="الكل" /></label>}
          {def.filters.filter((f): f is Exclude<Filter, string> => typeof f === 'object').map((f) => (
            <label key={f.sel} className="f">{f.label}<select value={sel[f.sel] ?? f.options[0][0]} onChange={(e) => setSel({ ...sel, [f.sel]: e.target.value })}>{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          ))}
          <span className="spacer" />
          {def.hint && <span className="muted" style={{ fontSize: 12.5, alignSelf: 'center' }}>{def.hint}</span>}
          <PrintButtons settings={st} />
        </div>
      </div>
      <PrintHead settings={st} title={def.title} sub={sub} />
      {err && <div className="alert err">{err}</div>}
      {data?.kpis && <div className={'grid ' + (data.kpis.length > 4 ? 'g5' : 'g4')}>{data.kpis.map((k: any) => <Stat key={k.l} label={k.l} value={k.t === 'money' ? jd(k.v) : k.v} />)}</div>}
      {data?.note && <div className="alert warn no-print">{data.note}</div>}
      {def.chart && data && <MonthChart rows={data.rows} labels={data.chart?.labels ?? []} />}
      {data && (def.twoCols && data.rows.length > 1
        ? <div className="two-cols">{[data.rows.slice(0, Math.ceil(data.rows.length / 2)), data.rows.slice(Math.ceil(data.rows.length / 2))].map((part, i) => <Table key={i} data={data} rows={part} fmt={fmt} totals={i === 1} />)}</div>
        : <Table data={data} rows={data.rows} fmt={fmt} totals />)}
    </div>
  );
}

function Table({ data, rows, fmt, totals }: { data: any; rows: any[]; fmt: (c: any, v: any) => any; totals: boolean }) {
  const isN = (c: any) => c.t === 'money' || c.t === 'num';
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{data.columns.map((c: any) => <th key={c.k} className={isN(c) ? 'n' : ''}>{c.l}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={data.columns.length} className="empty">ما في بيانات بهاي الشروط</td></tr>}
          {rows.map((r: any, i: number) => (
            <tr key={i} className={r.ok === false ? 'row-bad' : ''}>{data.columns.map((c: any) => <td key={c.k} className={isN(c) ? 'n' : c.t === 'date' ? 'num' : ''}>{fmt(c, r[c.k])}</td>)}</tr>
          ))}
        </tbody>
        {totals && data.totals && data.rows.length > 0 && (
          <tfoot><tr>{data.columns.map((c: any, i: number) => <td key={c.k} className={isN(c) ? 'n' : ''}>{i === 0 ? `المجموع (${data.rows.length})` : c.k in data.totals ? fmt(c, data.totals[c.k]) : ''}</td>)}</tr></tfoot>
        )}
      </table>
    </div>
  );
}

/** رسم أعمدة شهري بلونين (المخططات) */
function MonthChart({ rows, labels }: { rows: any[]; labels: string[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.a, r.b]));
  const W = 900, H = 240, bw = W / rows.length;
  return (
    <div className="card chart-card">
      <div className="legend"><span><i className="sw a" />{labels[0]}</span><span><i className="sw b" />{labels[1]}</span></div>
      <svg viewBox={`0 0 ${W} ${H + 24}`} preserveAspectRatio="none" style={{ width: '100%', height: 260 }}>
        {[0.25, 0.5, 0.75, 1].map((g) => <line key={g} x1={0} x2={W} y1={H - H * g} y2={H - H * g} className="grid-l" />)}
        {rows.map((r, i) => {
          const ha = (r.a / max) * H, hb = (r.b / max) * H, x = W - (i + 1) * bw; // يمين لشمال
          return (
            <g key={r.month}>
              <rect x={x + bw * 0.18} y={H - ha} width={bw * 0.3} height={ha} className="bar-a" rx={3}><title>{`${r.month}: ${jd(r.a)}`}</title></rect>
              <rect x={x + bw * 0.52} y={H - hb} width={bw * 0.3} height={hb} className="bar-b" rx={3}><title>{`${r.month}: ${jd(r.b)}`}</title></rect>
              <text x={x + bw / 2} y={H + 17} textAnchor="middle" className="ax">{r.month.slice(5)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** نقل المشترين بين الكشف الداخلي والخارجي */
export function MoveBuyers() {
  const [rows, setRows] = useState<any[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [q, setQ] = useState('');
  const load = () => api('/buyers').then((b: any[]) => setRows(b.filter((x) => x.id !== 9999)));
  useEffect(() => { load(); }, []);
  const move = async (internal: boolean) => { await api('/buyers/internal', { method: 'POST', body: { ids: [...picked], internal } }); setPicked(new Set()); load(); };
  const list = rows.filter((r) => !q || r.name.includes(q) || String(r.id).startsWith(q));
  const toggle = (id: number) => { const s = new Set(picked); s.has(id) ? s.delete(id) : s.add(id); setPicked(s); };
  return (
    <div className="stack">
      <div className="card filter-bar"><div className="filters">
        <label className="f wide">بحث<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم أو الرقم" /></label>
        <span className="spacer" />
        <span className="muted" style={{ alignSelf: 'center' }}>محدد: <b className="num">{picked.size}</b></span>
        <button className="btn" disabled={!picked.size} onClick={() => move(true)}>نقل للداخلي</button>
        <button className="btn primary" disabled={!picked.size} onClick={() => move(false)}>نقل للخارجي</button>
      </div></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th style={{ width: 40 }}></th><th className="n">الرقم</th><th>المشتري</th><th>الكشف</th><th className="n">رسومه</th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} className={'click' + (picked.has(r.id) ? ' row-on' : '')} onClick={() => toggle(r.id)}>
              <td><input type="checkbox" checked={picked.has(r.id)} readOnly /></td><td className="n">{r.id}</td><td>{r.name}</td>
              <td><span className={'badge ' + (r.is_internal ? '' : 'acc')}>{r.is_internal ? 'داخلي' : 'خارجي'}</span></td><td className="n">{Math.round((r.buyer_fee_rate ?? 0) * 1000) / 10}%</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

/** فهرس الطباعة: اختيار فواتير (فترة أو مزارع من/إلى) وطباعتها مرة وحدة */
export function PrintIndex({ settings, onOpen }: { settings: any; onOpen: (f: number, i: number) => void }) {
  const [from, setFrom] = useState(today()); const [to, setTo] = useState(today());
  const [farmer, setFarmer] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [printing, setPrinting] = useState<any[] | null>(null);
  useEffect(() => {
    api(`/invoices?from=${from}&to=${to}`).then((r: any[]) => {
      const list = farmer ? r.filter((x) => x.farmer_id === farmer.id) : r;
      setRows(list); setPicked(new Set(list.map((x) => x.farmer_id + '/' + x.invoice_no)));
    });
  }, [from, to, farmer]);
  const key = (r: any) => r.farmer_id + '/' + r.invoice_no;
  const toggle = (k: string) => { const s = new Set(picked); s.has(k) ? s.delete(k) : s.add(k); setPicked(s); };
  const go = () => setPrinting(rows.filter((r) => picked.has(key(r))));
  if (printing) return (
    <div className="stack">
      <div className="row no-print"><button className="btn" onClick={() => setPrinting(null)}>رجوع للفهرس</button><span className="muted">{printing.length} فاتورة جاهزة للطباعة</span><span className="spacer" /><PrintButtons settings={settings} /></div>
      {printing.map((r) => <div key={key(r)} className="page-break"><InvoiceView farmerId={r.farmer_id} invoiceNo={r.invoice_no} onBack={() => {}} batch /></div>)}
    </div>
  );
  const total = rows.filter((r) => picked.has(key(r))).reduce((s, r) => s + r.net, 0);
  return (
    <div className="stack">
      <div className="card filter-bar"><div className="filters">
        <label className="f">من<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="f">إلى<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="f wide">المزارع (فاتورة المزارع من/إلى)<PartyPicker kind="farmers" value={farmer} onChange={setFarmer} placeholder="كل المزارعين" /></label>
        <span className="spacer" />
        <button className="btn" onClick={() => setPicked(new Set(rows.map(key)))}>تحديد الكل</button>
        <button className="btn" onClick={() => setPicked(new Set())}>إلغاء التحديد</button>
        <button className="btn primary" disabled={!picked.size} onClick={go}>طباعة المحدد ({picked.size})</button>
      </div></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th style={{ width: 40 }}></th><th className="n">الفاتورة</th><th>التاريخ</th><th>المزارع</th><th className="n">الشحنة</th><th className="n">السطور</th><th className="n">الخام</th><th className="n">الصافي</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={9} className="empty">ما في فواتير بهاي الفترة</td></tr>}
            {rows.map((r) => (
              <tr key={key(r)} className={'click' + (picked.has(key(r)) ? ' row-on' : '')} onClick={() => toggle(key(r))}>
                <td><input type="checkbox" checked={picked.has(key(r))} readOnly /></td><td className="n"><b>{r.invoice_no}</b></td><td className="num">{r.date}</td>
                <td><span className="muted num">{r.farmer_id}</span> {r.farmer_name}</td><td className="n">{r.shipment_no}</td><td className="n">{r.lines}</td>
                <td className="n">{jd(r.gross)}</td><td className="n"><b>{jd(r.net)}</b></td>
                <td><button className="btn sm" onClick={(e) => { e.stopPropagation(); onOpen(r.farmer_id, r.invoice_no); }}>عرض</button></td>
              </tr>
            ))}
          </tbody>
          {rows.length > 0 && <tfoot><tr><td colSpan={7}>المحدد {picked.size} من {rows.length}</td><td className="n">{jd(total)}</td><td></td></tr></tfoot>}
        </table>
      </div>
    </div>
  );
}
