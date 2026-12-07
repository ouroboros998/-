import { useEffect, useState } from 'react';
import { api, jd, qn, today, can, type Me } from '../api';
import { PartyPicker, Stat, useToast } from '../components';
import { PrintButtons, PrintHead } from './Reports';
import { ReportPage } from './Kashf';

/* ---------------- الترحيل اليومي ---------------- */
export function Posting({ me }: { me: Me }) {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [p, setP] = useState<any>(null);
  const [list, setList] = useState<any[]>([]);
  const [pw, setPw] = useState('');
  const load = () => { api(`/posting/${date}/preview`).then(setP); api('/posting').then(setList); };
  useEffect(load, [date]);
  const post = async () => {
    if (!pw) return toast.err('أدخل كلمة السر للتأكيد');
    try { await api('/posting/' + date, { method: 'POST', body: { password: pw } }); setPw(''); toast.ok('تم ترحيل يوم ' + date); load(); setShowRes(true); }
    catch (e: any) { toast.err(e.message); setPw(''); }
  };
  const [showRes, setShowRes] = useState(false);
  const unpost = async () => {
    if (!confirm(`إلغاء ترحيل يوم ${date}؟ سيصبح قابلاً للإدخال من جديد.`)) return;
    try { await api('/posting/' + date, { method: 'DELETE' }); load(); } catch (e: any) { toast.err(e.message); }
  };
  if (showRes) return (
    <div className="stack">
      <div className="row no-print"><button className="btn" onClick={() => setShowRes(false)}>رجوع للترحيل</button><span className="muted">النتائج اليومية ليوم <b className="num">{date}</b></span></div>
      <ReportPage key={date} id="dailyResults" date={date} settings={null} />
    </div>
  );
  return (
    <div className="stack">
      {toast.node}
      <div className="page-head"><div><h1>ترحيل البيانات</h1><div className="muted">يقفل اليوم: بعده لا يُضاف عليه إلا من لوحة التعديلات، وكل تعديل يُسجّل باسم صاحبه</div></div></div>
      {p && (
        <div className="grid g6">
          <Stat label="سطور البيع" value={p.lines} />
          <Stat label="الفواتير" value={p.invoices} />
          <Stat label="مبيعات اليوم" value={jd(p.gross)} />
          <Stat label="عمولة اليوم" value={jd(p.commission)} tone="pos" />
          <Stat label={`مقبوضات (${p.payments.count})`} value={jd(p.payments.total)} />
          <Stat label={`مصروف للمزارعين (${p.payouts.count})`} value={jd(p.payouts.total)} />
        </div>
      )}
      <div className="split-c">
        <div className="card pane">
          <div className="sec-t"><h2>تنبيهات قبل الترحيل</h2>{p && <span className={'badge ' + (p.warnings.noPrice || p.warnings.oversold.length ? 'warn' : 'good')}>{p.warnings.noPrice + p.warnings.oversold.length || 'لا يوجد'}</span>}</div>
          <div className="scroll" style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {p && !p.warnings.noPrice && !p.warnings.oversold.length && <div className="alert ok">كل شيء سليم لهذا اليوم.</div>}
            {p?.warnings.noPrice > 0 && <div className="alert warn">{p.warnings.noPrice} سطر بيع بدون سعر. راجعها قبل الترحيل.</div>}
            {p?.warnings.oversold.length > 0 && (
              <div className="alert warn">
                بيع أكثر من الداخل (الكشف السالب):
                {p.warnings.oversold.map((o: any) => <div key={o.farmer_id + '/' + o.shipment_no + '/' + o.item_name}>{o.farmer} · شحنة {o.shipment_no} · {o.item_name}: دخل {o.intake} وبيع {o.sold}</div>)}
              </div>
            )}
            <h2 style={{ margin: '8px 0 0' }}>الأيام المرحّلة</h2>
            <table>
              <thead><tr><th>اليوم</th><th>رحّله</th><th>وقت الترحيل</th></tr></thead>
              <tbody>
                {list.length === 0 && <tr><td colSpan={3} className="empty">لم يُرحَّل أي يوم بعد</td></tr>}
                {list.map((d) => <tr key={d.date} className="click" onClick={() => setDate(d.date)}><td className="num">{d.date}</td><td>{d.closed_by_name}</td><td className="num">{d.closed_at}</td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card side-form">
          <div className="form-title"><span className="step teal">✓</span>ترحيل يوم <span className="num">{date}</span></div>
          <div className="row">
            <label className="f">اليوم<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <div className="muted" style={{ fontSize: 12.5 }}>بعد الترحيل يتقفل اليوم على مدخل البيانات، والتعديل بيصير من «لوحة التعديلات» وبينسجل باسم اللي عدّل.</div>
            {p?.closed ? (
              <>
                <span className="alert ok" style={{ textAlign: 'center' }}>هذا اليوم مرحّل</span>
                <button className="btn primary" onClick={() => setShowRes(true)}>طباعة النتائج اليومية</button>
                {can(me, 'owner') && <button className="btn danger" onClick={unpost}>إلغاء الترحيل</button>}
              </>
            ) : (
              <>
                <label className="f">كلمة السر للتأكيد<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && post()} /></label>
                <button className="btn primary" onClick={post}>ترحيل البيانات</button>
                <button className="btn" onClick={() => setShowRes(true)}>معاينة النتائج قبل الترحيل</button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- كشف البيات ---------------- */
export function Leftover({ settings }: { settings: any }) {
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  useEffect(() => { api('/reports/leftover').then(setRows); }, []);
  const shown = rows.filter((r) => !q || r.farmer.includes(q) || String(r.farmer_id) === q || r.item_name.includes(q));
  return (
    <div className="stack">
      <div className="page-head no-print"><div><h1>كشف البيات</h1><div className="muted">البضاعة الداخلة ولم تُبع بعد، لكل مزارع وشحنة وصنف</div></div><PrintButtons settings={settings} /></div>
      <div className="row no-print"><label className="f" style={{ width: 260 }}>بحث<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="المزارع أو الرقم أو الصنف" /></label></div>
      <PrintHead settings={settings} title="كشف البيات" sub={today()} />
      <div className="table-wrap">
        <table>
          <thead><tr><th className="n">الرقم</th><th>المزارع</th><th className="n">الشحنة</th><th>الصنف</th><th className="n">الداخل</th><th className="n">المباع والمفرّغ</th><th className="n">الباقي</th><th>آخر تثبيت</th></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={8} className="empty">لا توجد بضاعة باقية</td></tr>}
            {shown.map((r) => (
              <tr key={r.farmer_id + '/' + r.shipment_no + '/' + r.item_name}>
                <td className="n">{r.farmer_id}</td><td>{r.farmer}</td><td className="n">{r.shipment_no}</td><td>{r.item_name}</td>
                <td className="n">{r.intake}</td><td className="n">{r.sold}</td><td className={'n ' + (r.remaining < 0 ? 'neg' : 'pos')}><b>{r.remaining}</b></td><td className="num">{r.last_date}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- مراجعة اليومية ولوحة التعديلات ---------------- */
export function Daybook({ me, editable, settings }: { me: Me; editable: boolean; settings: any }) {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [d, setD] = useState<any>(null);
  const [edit, setEdit] = useState<any>(null);
  const load = () => api('/daybook?date=' + date).then(setD);
  useEffect(() => { load(); }, [date]);
  const canEdit = editable && can(me, 'accountant');

  const saveSale = async () => {
    try {
      const body: any = {
        buyer_id: edit.buyer?.id ?? edit.buyer_id, item_name: edit.item_name,
        qty: Number(edit.qty) || 0, qty_info: Number(edit.qty_info) || 0, weight: Number(edit.weight) || 0,
        price: Number(edit.price) || 0, wages: Number(edit.wages) || 0, wages2: Number(edit.wages2) || 0, unloaded: Number(edit.unloaded) || 0,
      };
      await api('/sales/' + edit.id, { method: 'PUT', body });
      toast.ok('حُفظ التعديل وسُجّل باسمك'); setEdit(null); load();
    } catch (e: any) { toast.err(e.message); }
  };
  const del = async (path: string, id: number) => {
    if (!confirm('حذف؟ سيُسجَّل الحذف باسمك.')) return;
    try { await api(`/${path}/${id}`, { method: 'DELETE' }); load(); } catch (e: any) { toast.err(e.message); }
  };
  const editMoney = async (path: string, row: any) => {
    const v = prompt('المبلغ الجديد:', String(row.amount));
    if (v === null) return;
    try { await api(`/${path}/${row.id}`, { method: 'PUT', body: { amount: Number(v) } }); load(); toast.ok('حُفظ'); } catch (e: any) { toast.err(e.message); }
  };

  return (
    <div className="stack">
      {toast.node}
      <div className="page-head no-print">
        <div><h1>{editable ? 'لوحة التعديلات' : 'مراجعة اليومية'}</h1>
          <div className="muted">{editable ? 'تعديل أو حذف أي حركة حتى بعد الترحيل. كل تعديل يُسجّل باسمك.' : 'كل حركات اليوم مرتبة حسب الإدخال'}</div></div>
        <PrintButtons settings={settings} />
      </div>
      <div className="row no-print">
        <label className="f" style={{ width: 160 }}>اليوم<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {d && (d.closed ? <span className="badge acc">مرحّل</span> : <span className="badge">غير مرحّل</span>)}
      </div>
      <PrintHead settings={settings} title="مراجعة اليومية" sub={date} />
      {d && (
        <>
          <h2>البيع ({d.sales.length})</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th className="n">فاتورة</th><th>المزارع</th><th className="n">ش</th><th>المشتري</th><th>الصنف</th><th className="n">العدد</th><th className="n">الوزن</th><th className="n">السعر</th><th className="n">الخام</th><th className="n">أجور</th><th>أدخله</th>{canEdit && <th className="no-print"></th>}</tr></thead>
              <tbody>
                {d.sales.length === 0 && <tr><td colSpan={12} className="empty">لا يوجد بيع</td></tr>}
                {d.sales.map((l: any) => edit?.id === l.id ? (
                  <tr key={l.id} style={{ background: 'var(--accent-soft)' }}>
                    <td className="n">{l.invoice_no}</td><td>{l.farmer_name}</td><td className="n">{l.shipment_no}</td>
                    <td style={{ minWidth: 180 }}><PartyPicker kind="buyers" value={edit.buyer ?? { id: l.buyer_id, name: l.buyer_name }} onChange={(b) => setEdit({ ...edit, buyer: b })} /></td>
                    <td><input value={edit.item_name} onChange={(e) => setEdit({ ...edit, item_name: e.target.value })} style={{ width: 90 }} /></td>
                    <td><input className="num" value={l.unloaded ? edit.unloaded : (edit.qty || edit.qty_info)} onChange={(e) => setEdit(l.unloaded ? { ...edit, unloaded: e.target.value } : l.qty_info ? { ...edit, qty_info: e.target.value } : { ...edit, qty: e.target.value })} style={{ width: 60 }} /></td>
                    <td><input className="num" value={edit.weight} onChange={(e) => setEdit({ ...edit, weight: e.target.value })} style={{ width: 60 }} /></td>
                    <td><input className="num" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} style={{ width: 70 }} /></td>
                    <td></td>
                    <td><input className="num" value={edit.wages} onChange={(e) => setEdit({ ...edit, wages: e.target.value })} style={{ width: 60 }} /></td>
                    <td></td>
                    <td className="row" style={{ gap: 4 }}><button className="btn sm primary" onClick={saveSale}>حفظ</button><button className="btn sm" onClick={() => setEdit(null)}>إلغاء</button></td>
                  </tr>
                ) : (
                  <tr key={l.id}>
                    <td className="n">{l.invoice_no}</td><td>{l.farmer_id} - {l.farmer_name}</td><td className="n">{l.shipment_no}</td><td>{l.buyer_id} - {l.buyer_name}</td><td>{l.item_name}</td>
                    <td className="n">{l.unloaded ? <span className="badge">تفريغ {qn(l.unloaded)}</span> : qn(l.qty || l.qty_info)}</td><td className="n">{qn(l.weight)}</td><td className="n">{jd(l.price)}</td><td className="n">{jd(l.gross)}</td><td className="n">{l.wages ? jd(l.wages) : ''}</td><td>{l.user_name ?? ''}</td>
                    {canEdit && <td className="row no-print" style={{ gap: 4 }}><button className="btn sm" onClick={() => setEdit({ ...l, porterage: l.porterage_rate_value })}>تعديل</button><button className="btn sm danger" onClick={() => del('sales', l.id)}>حذف</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid g2">
            <div>
              <h2>القبض ({d.payments.length})</h2>
              <div className="table-wrap"><table>
                <thead><tr><th>المشتري</th><th className="n">المبلغ</th>{canEdit && <th className="no-print"></th>}</tr></thead>
                <tbody>{d.payments.map((p: any) => <tr key={p.id}><td>{p.buyer_id} - {p.buyer_name}</td><td className="n">{jd(p.amount)}</td>
                  {canEdit && <td className="row no-print" style={{ gap: 4 }}><button className="btn sm" onClick={() => editMoney('payments', p)}>تعديل</button><button className="btn sm danger" onClick={() => del('payments', p.id)}>حذف</button></td>}</tr>)}</tbody>
              </table></div>
            </div>
            <div>
              <h2>التسديد للمزارعين ({d.payouts.length})</h2>
              <div className="table-wrap"><table>
                <thead><tr><th>المزارع</th><th className="n">المبلغ</th>{canEdit && <th className="no-print"></th>}</tr></thead>
                <tbody>{d.payouts.map((p: any) => <tr key={p.id}><td>{p.farmer_id} - {p.farmer_name}</td><td className="n">{jd(p.amount)}</td>
                  {canEdit && <td className="row no-print" style={{ gap: 4 }}><button className="btn sm" onClick={() => editMoney('payouts', p)}>تعديل</button><button className="btn sm danger" onClick={() => del('payouts', p.id)}>حذف</button></td>}</tr>)}</tbody>
              </table></div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
