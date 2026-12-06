import { useEffect, useRef, useState } from 'react';
import { api, jd, today } from '../api';
import { PartyPicker, enterNext, useToast } from '../components';

/** القبض من المشترين */
export function Receipts({ canDelete }: { canDelete: boolean }) {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [buyer, setBuyer] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'cheque'>('cash');
  const [ref, setRef] = useState('');
  const [debt, setDebt] = useState<number | null>(null);
  const [list, setList] = useState<any[]>([]);
  const rAmount = useRef<HTMLInputElement>(null);
  const rBuyer = useRef<HTMLInputElement>(null);

  const load = () => api('/payments?date=' + date).then(setList);
  useEffect(() => { load(); }, [date]);
  useEffect(() => {
    if (!buyer) { setDebt(null); return; }
    api('/reports/buyer/' + buyer.id).then((r: any) => setDebt(r.debt));
  }, [buyer, list]);

  const save = async () => {
    if (!buyer || !Number(amount)) return toast.err('اختر المشتري وأدخل المبلغ');
    try {
      await api('/payments', { method: 'POST', body: { buyer_id: buyer.id, amount: Number(amount), method, ref_no: ref || null, date } });
      toast.ok(`قُبض ${jd(Number(amount))} من ${buyer.name}`);
      setAmount(''); setRef(''); setBuyer(null); load();
      setTimeout(() => rBuyer.current?.focus(), 0);
    } catch (e: any) { toast.err(e.message); }
  };
  const del = async (id: number) => { if (confirm('حذف هذه الدفعة؟')) { await api('/payments/' + id, { method: 'DELETE' }); load(); } };
  const total = list.reduce((s, p) => s + p.amount, 0);

  return (
    <div className="stack split-a">
      {toast.node}
      <div className="page-head"><div><h1>القبض من المشترين</h1></div></div>
      <div className="card side-form">
        <div className="row">
          <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="f" style={{ flex: '2 1 240px' }}>المشتري
            <PartyPicker kind="buyers" value={buyer} onChange={setBuyer} inputRef={rBuyer} autoFocus placeholder="الاسم أو الرقم" onEnter={() => rAmount.current?.focus()} />
          </label>
          <label className="f" style={{ width: 130 }}>المبلغ
            <input ref={rAmount} className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} />
          </label>
          <div className="seg">
            <button className={method === 'cash' ? 'on' : ''} onClick={() => setMethod('cash')}>نقد</button>
            <button className={method === 'cheque' ? 'on' : ''} onClick={() => setMethod('cheque')}>شيك</button>
          </div>
          {method === 'cheque' && <label className="f" style={{ width: 120 }}>رقم الشيك<input value={ref} onChange={(e) => setRef(e.target.value)} /></label>}
          <button className="btn primary" onClick={save}>حفظ</button>
        </div>
        {debt !== null && <div className={'alert ' + (debt > 0 ? 'warn' : 'ok')} style={{ marginTop: 10 }}>مديونية {buyer?.name} الحالية: <b className="num">{jd(debt)}</b> دينار</div>}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>المشتري</th><th>الطريقة</th><th className="n">المبلغ</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={4} className="empty">لا توجد دفعات في هذا اليوم</td></tr>}
            {list.map((p) => (
              <tr key={p.id}><td>{p.buyer_id} - {p.buyer_name}</td><td>{p.method === 'cheque' ? 'شيك ' + (p.ref_no ?? '') : 'نقد'}</td>
                <td className="n">{jd(p.amount)}</td><td>{canDelete && <button className="btn sm danger" onClick={() => del(p.id)}>حذف</button>}</td></tr>
            ))}
          </tbody>
          {list.length > 0 && <tfoot><tr><td colSpan={2}>مجموع مقبوضات اليوم ({list.length})</td><td className="n">{jd(total)}</td><td></td></tr></tfoot>}
        </table>
      </div>
    </div>
  );
}

/** سحوبات المزارعين (التسديد) */
export function Payouts({ canDelete }: { canDelete: boolean }) {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [farmer, setFarmer] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [receiver, setReceiver] = useState('');
  const [deliverer, setDeliverer] = useState('');
  const [ent, setEnt] = useState<number | null>(null);
  const [list, setList] = useState<any[]>([]);
  const rAmount = useRef<HTMLInputElement>(null);
  const rRecv = useRef<HTMLInputElement>(null);
  const rFarmer = useRef<HTMLInputElement>(null);

  const load = () => api('/payouts?date=' + date).then(setList);
  useEffect(() => { load(); }, [date]);
  useEffect(() => {
    if (!farmer) { setEnt(null); return; }
    api('/reports/farmer/' + farmer.id).then((r: any) => setEnt(r.entitlement));
  }, [farmer, list]);

  const save = async () => {
    if (!farmer || !Number(amount)) return toast.err('اختر المزارع وأدخل المبلغ');
    if (ent !== null && Number(amount) > ent + 0.001 && !confirm(`المبلغ أكبر من استحقاق المزارع (${jd(ent)}). هل تريد المتابعة؟`)) return;
    try {
      await api('/payouts', { method: 'POST', body: { farmer_id: farmer.id, amount: Number(amount), received_by: receiver || null, delivered_by: deliverer || null, date } });
      toast.ok(`صُرف ${jd(Number(amount))} لـ ${farmer.name}`);
      setAmount(''); setReceiver(''); setFarmer(null); load();
      setTimeout(() => rFarmer.current?.focus(), 0);
    } catch (e: any) { toast.err(e.message); }
  };
  const del = async (id: number) => { if (confirm('حذف هذا السحب؟')) { await api('/payouts/' + id, { method: 'DELETE' }); load(); } };
  const total = list.reduce((s, p) => s + p.amount, 0);

  return (
    <div className="stack split-a">
      {toast.node}
      <div className="page-head"><div><h1>تسديد المزارعين</h1></div></div>
      <div className="card side-form">
        <div className="row">
          <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="f" style={{ flex: '2 1 240px' }}>المزارع
            <PartyPicker kind="farmers" value={farmer} onChange={setFarmer} inputRef={rFarmer} autoFocus placeholder="الاسم أو الرقم" onEnter={() => rAmount.current?.focus()} />
          </label>
          <label className="f" style={{ width: 130 }}>المبلغ
            <input ref={rAmount} className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => enterNext(e, rRecv)} />
          </label>
          <label className="f" style={{ width: 150 }}>المستلم
            <input ref={rRecv} value={receiver} onChange={(e) => setReceiver(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} />
          </label>
          <label className="f" style={{ width: 150 }}>المسلّم
            <input value={deliverer} onChange={(e) => setDeliverer(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} />
          </label>
          <button className="btn primary" onClick={save}>صرف</button>
        </div>
        {ent !== null && <div className={'alert ' + (ent > 0 ? 'ok' : 'warn')} style={{ marginTop: 10 }}>استحقاق {farmer?.name} الحالي: <b className="num">{jd(ent)}</b> دينار</div>}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>المزارع</th><th>المستلم</th><th>المسلّم</th><th className="n">المبلغ</th><th></th></tr></thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={5} className="empty">لا توجد سحوبات في هذا اليوم</td></tr>}
            {list.map((p) => (
              <tr key={p.id}><td>{p.farmer_id} - {p.farmer_name}</td><td>{p.received_by}</td><td>{p.delivered_by}</td>
                <td className="n">{jd(p.amount)}</td><td>{canDelete && <button className="btn sm danger" onClick={() => del(p.id)}>حذف</button>}</td></tr>
            ))}
          </tbody>
          {list.length > 0 && <tfoot><tr><td colSpan={3}>مجموع سحوبات اليوم ({list.length})</td><td className="n">{jd(total)}</td><td></td></tr></tfoot>}
        </table>
      </div>
    </div>
  );
}
