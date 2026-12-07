import { useEffect, useState } from 'react';
import { api, jd, today } from '../api';
import { Stat, useToast } from '../components';

/** لوحة اليوم */
export function Dashboard({ go }: { go: (page: string) => void }) {
  const [date, setDate] = useState(today());
  const [d, setD] = useState<any>(null);
  const [inv, setInv] = useState<any[]>([]);
  useEffect(() => {
    api('/reports/daily?date=' + date).then(setD);
    api(`/invoices?from=${date}&to=${date}`).then(setInv);
  }, [date]);
  return (
    <div className="stack">
      <div className="page-head">
        <div><h1>اليوم</h1><div className="muted">ملخص حركة السوق</div></div>
        <label className="f">التاريخ<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      {d && (
        <div className="grid g4">
          <Stat label="مبيعات اليوم (الخام)" value={jd(d.totalGross)} />
          <Stat label="عمولة اليوم" value={jd(d.totalCommission)} tone="pos" />
          <Stat label="مقبوضات من المشترين" value={jd(d.payments)} />
          <Stat label="مصروف للمزارعين" value={jd(d.payouts)} />
        </div>
      )}
      <div className="grid g4">
        <button className="btn primary" style={{ padding: 16 }} onClick={() => go('sales')}>بيع جديد</button>
        <button className="btn" style={{ padding: 16 }} onClick={() => go('intake')}>تثبيت بضاعة</button>
        <button className="btn" style={{ padding: 16 }} onClick={() => go('receipts')}>قبض من مشتري</button>
        <button className="btn" style={{ padding: 16 }} onClick={() => go('payouts')}>تسديد مزارع</button>
      </div>
      <div className="card">
        <h2>فواتير اليوم ({inv.length})</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th className="n">الفاتورة</th><th>المزارع</th><th className="n">الشحنة</th><th className="n">السطور</th><th className="n">الخام</th><th className="n">الصافي</th></tr></thead>
            <tbody>
              {inv.length === 0 && <tr><td colSpan={6} className="empty">لا توجد فواتير بعد</td></tr>}
              {inv.map((r) => (
                <tr key={r.invoice_no + '/' + r.farmer_id}><td className="n">{r.invoice_no}</td><td>{r.farmer_name}</td><td className="n">{r.shipment_no}</td><td className="n">{r.lines}</td><td className="n">{jd(r.gross)}</td><td className="n pos">{jd(r.net)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** إدارة المزارعين والمشترين */
export function Parties({ kind, canEdit }: { kind: 'farmers' | 'buyers'; canEdit: boolean }) {
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any>(null);
  const load = () => api('/' + kind).then(setRows);
  const [st, setSt] = useState<any>(null);
  useEffect(() => { api('/settings').then(setSt).catch(() => {}); }, []);
  const P = (v: number | undefined, d: number) => +(((v ?? d) * 100).toFixed(2));
  useEffect(() => { load(); setEdit(null); }, [kind]);
  const isF = kind === 'farmers';
  const shown = rows.filter((r) => !q || r.name.includes(q) || String(r.id) === q).slice(0, 300);

  const save = async () => {
    try {
      const body = isF
        ? { name: edit.name, phone: edit.phone || null, commission_rate: Number(edit.commission_rate) / 100, porterage: Number(edit.porterage), seller_fee_rate: Number(edit.seller_fee_rate || 0) / 100 }
        : { name: edit.name, phone: edit.phone || null, buyer_fee_rate: Number(edit.buyer_fee_rate) / 100, is_internal: edit.is_internal ? 1 : 0 };
      if (edit.id) await api(`/${kind}/${edit.id}`, { method: 'PUT', body });
      else await api('/' + kind, { method: 'POST', body: { ...body, ...(edit.newId ? { id: Number(edit.newId) } : {}) } });
      toast.ok('حُفظ');
      setEdit(null); load();
    } catch (e: any) { toast.err(e.message); }
  };

  const open = (r?: any) => setEdit(r
    ? { ...r, commission_rate: +(r.commission_rate * 100).toFixed(2), seller_fee_rate: +((r.seller_fee_rate ?? 0) * 100).toFixed(2), buyer_fee_rate: +((r.buyer_fee_rate ?? 0) * 100).toFixed(2) }
    : isF ? { name: '', commission_rate: P(st?.default_commission, 0.06), porterage: st?.default_porterage ?? 1, seller_fee_rate: P(st?.default_seller_fee, 0) } : { name: '', buyer_fee_rate: P(st?.default_buyer_fee, 0.02), is_internal: 0 });

  return (
    <div className="stack">
      {toast.node}
      <div className="page-head">
        <div><h1>{isF ? 'المزارعون' : 'المشترون'}</h1><div className="muted">{rows.length} {isF ? 'مزارع' : 'مشترٍ'}</div></div>
        <button className="btn primary" onClick={() => open()}>{isF ? 'مزارع جديد' : 'مشترٍ جديد'}</button>
      </div>
      {edit && (
        <div className="card">
          <h2>{edit.id ? 'تعديل' : 'إضافة'}</h2>
          <div className="row">
            {!edit.id && <label className="f" style={{ width: 100 }}>الرقم<input className="num" value={edit.newId ?? ''} placeholder="تلقائي" onChange={(e) => setEdit({ ...edit, newId: e.target.value })} /></label>}
            <label className="f" style={{ flex: '2 1 220px' }}>الاسم<input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label className="f" style={{ width: 150 }}>الهاتف<input className="num" value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
            {!canEdit ? <span className="muted" style={{ paddingBottom: 8 }}>تُطبَّق النسب الافتراضية</span> : isF ? (
              <>
                <label className="f" style={{ width: 110 }}>الكمسيون %<input className="num" value={edit.commission_rate} onChange={(e) => setEdit({ ...edit, commission_rate: e.target.value })} /></label>
                <label className="f" style={{ width: 110 }}>العتالة (قرش)<input className="num" value={edit.porterage} onChange={(e) => setEdit({ ...edit, porterage: e.target.value })} /></label>
                <label className="f" style={{ width: 110 }}>رسوم البلدية %<input className="num" value={edit.seller_fee_rate} onChange={(e) => setEdit({ ...edit, seller_fee_rate: e.target.value })} /></label>
                {st && <div className="seg" style={{ alignSelf: 'flex-end' }}>
                  <button title="النسبة العامة من الإعدادات" onClick={() => setEdit({ ...edit, commission_rate: P(st.default_commission, 0.06), seller_fee_rate: P(st.default_seller_fee, 0), porterage: st.default_porterage ?? 1 })}>النسبة العامة</button>
                  <button title="الكمسيون المخفّض من الإعدادات" onClick={() => setEdit({ ...edit, commission_rate: P(st.low_commission_rate, 0.03) })}>المخفّض {P(st.low_commission_rate, 0.03)}%</button>
                </div>}
              </>
            ) : (
              <>
                <label className="f" style={{ width: 110 }}>رسوم البلدية %<input className="num" value={edit.buyer_fee_rate} onChange={(e) => setEdit({ ...edit, buyer_fee_rate: e.target.value })} /></label>
                <label className="f" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 8 }}>
                  <input type="checkbox" checked={!!edit.is_internal} onChange={(e) => setEdit({ ...edit, is_internal: e.target.checked })} />داخلي (لا يظهر في الكشف الخارجي)
                </label>
              </>
            )}
            <button className="btn primary" onClick={save}>حفظ</button>
            <button className="btn" onClick={() => setEdit(null)}>إلغاء</button>
          </div>
          {edit.id && isF && <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>تغيير النسب يطبّق على المبيعات الجديدة فقط، ولا يغيّر الفواتير السابقة.</div>}
        </div>
      )}
      <div className="row"><label className="f" style={{ width: 260 }}>بحث<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم أو الرقم" /></label></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th className="n">الرقم</th><th>الاسم</th><th>الهاتف</th>{isF ? <><th className="n">الكمسيون</th><th className="n">البلدية</th><th className="n">العتالة</th></> : <><th className="n">الرسوم</th><th>النوع</th></>}<th></th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}><td className="n">{r.id}</td><td>{r.name}</td><td className="num">{r.phone ?? ''}</td>
                {isF ? <><td className="n">{+(r.commission_rate * 100).toFixed(2)}% {st && Math.abs(r.commission_rate - st.default_commission) > 1e-9 && <span className="badge warn">خاص</span>}</td><td className="n">{+((r.seller_fee_rate ?? 0) * 100).toFixed(2)}%</td><td className="n">{r.porterage}</td></>
                  : <><td className="n">{+(r.buyer_fee_rate * 100).toFixed(2)}% {st && Math.abs(r.buyer_fee_rate - st.default_buyer_fee) > 1e-9 && <span className="badge warn">خاص</span>}</td><td>{r.is_internal ? <span className="badge">داخلي</span> : ''}</td></>}
                <td>{canEdit && <button className="btn sm" onClick={() => open(r)}>تعديل</button>}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** الإعدادات والأصناف */
export function Settings() {
  const toast = useToast();
  const [s, setS] = useState<any>(null);
  const [items, setItems] = useState<any[]>([]);
  const [newItem, setNewItem] = useState('');
  useEffect(() => { api('/settings').then(setS); api('/items').then(setItems); }, []);
  if (!s) return null;
  const pct = (k: string) => +(s[k] * 100).toFixed(2);
  const setPct = (k: string, v: string) => setS({ ...s, [k]: Number(v) / 100 });
  const save = async () => {
    try { setS(await api('/settings', { method: 'PUT', body: s })); toast.ok('حُفظت الإعدادات'); } catch (e: any) { toast.err(e.message); }
  };
  const addItem = async () => {
    if (!newItem.trim()) return;
    await api('/items', { method: 'POST', body: { name: newItem.trim() } });
    setNewItem(''); setItems(await api('/items'));
  };
  const field = (k: string, label: string, w = 260) => (
    <label className="f" style={{ width: w }}>{label}<input value={s[k] ?? ''} onChange={(e) => setS({ ...s, [k]: e.target.value })} /></label>
  );
  const rate = (k: string, label: string, hint?: string) => (
    <label className="f">{label}<input className="num" value={pct(k)} onChange={(e) => setPct(k, e.target.value)} />{hint && <small className="muted">{hint}</small>}</label>
  );
  return (
    <div className="stack settings-grid">
      {toast.node}
      <div className="page-head"><div><h1>الإعدادات</h1></div><button className="btn primary" onClick={save}>حفظ الإعدادات</button></div>
      <div className="card">
        <h2>ترويسة الطباعة (الكليشيه)</h2>
        <div className="form-grid">
          {field('shop_title', 'اسم المؤسسة')}{field('business_type', 'نوع العمل')}{field('market_place', 'مكان السوق')}
          {field('phone1', 'خلوي 1')}{field('phone2', 'خلوي 2')}{field('office_phone', 'مكتب')}{field('fax', 'فاكس')}
          {field('print_header', 'سطر إضافي برأس الطباعة')}{field('print_footer', 'سطر بأسفل الفواتير')}
        </div>
      </div>
      <div className="card">
        <h2>النسب (بتنطبق على الحركات الجديدة)</h2>
        <div className="form-grid">
          {rate('default_commission', 'كمسيون المزارع %')}
          {rate('low_commission_rate', 'الكمسيون المخفّض «3%» %', 'لمزارعين محددين')}
          {rate('refund_rate', 'المرتجع % من خامهم', 'لمزارعين الكمسيون المخفّض')}
          {rate('default_seller_fee', 'رسوم البلدية على المزارع %')}
          {rate('default_buyer_fee', 'رسوم المشتري الداخلي %')}
          {rate('external_buyer_fee', 'رسوم المشتري الخارجي %')}
          {rate('import_fee_rate', 'رسوم المستورد %')}
          {rate('tax_rate', 'ضريبة المبيعات على العمولة %')}
          <label className="f">وحدة العتالة (دينار لكل عبوة)<input className="num" value={s.porterage_rate} onChange={(e) => setS({ ...s, porterage_rate: Number(e.target.value) })} /></label>
          <label className="f">العتالة الافتراضية للمزارع<input className="num" value={s.default_porterage ?? 1} onChange={(e) => setS({ ...s, default_porterage: Number(e.target.value) })} /></label>
          <label className="f">ورق الطباعة
            <select value={s.paper_size} onChange={(e) => setS({ ...s, paper_size: e.target.value })}><option value="A4">A4</option><option value="A5">A5</option></select>
          </label>
        </div>
        <div className="muted" style={{ fontSize: 12.5, marginTop: 8 }}>كل سطر بيع بيحفظ النسب اللي انباع فيها، فتغيير النسب هون ما بيغيّر الفواتير القديمة. نسب كل مزارع أو مشترٍ بتتعدّل من قائمته.</div>
      </div>
      <div className="card">
        <h2>الأصناف ({items.length})</h2>
        <div className="row" style={{ marginBottom: 10 }}>
          <label className="f" style={{ width: 240 }}>صنف جديد<input value={newItem} onChange={(e) => setNewItem(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addItem()} /></label>
          <button className="btn" onClick={addItem}>إضافة</button>
        </div>
        <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>«نسبة البلدية» تُستعمل في حاسبة المتفرقة: وزن البضاعة × النسبة. «خشب مسترد» يعني أن عبواته تُحسب على المشتري.</div>
        <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 330px)', overflowY: 'auto' }}>
          <table>
            <thead><tr><th>الصنف</th><th className="n">نسبة البلدية (دينار/كغم)</th><th>العبوات</th></tr></thead>
            <tbody>{items.map((i) => (
              <tr key={i.id}>
                <td><b>{i.name}</b></td>
                <td className="n"><input className="num" style={{ width: 110, minHeight: 32 }} defaultValue={i.municipal_rate || ''} placeholder="0"
                  onBlur={async (e) => { const v = Number(e.target.value) || 0; if (v !== (i.municipal_rate || 0)) { await api('/items/' + i.id, { method: 'PUT', body: { municipal_rate: v } }); setItems(await api('/items')); } }} /></td>
                <td><button className={'badge ' + (i.returnable ? 'acc' : '')} style={{ border: 0, cursor: 'pointer' }}
                  onClick={async () => { await api('/items/' + i.id, { method: 'PUT', body: { returnable: !i.returnable } }); setItems(await api('/items')); }}>
                  {i.returnable ? 'خشب مسترد' : 'عادية'}</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
