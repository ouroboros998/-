import { ChangeList } from './Edits';
import { Fragment, useEffect, useRef, useState } from 'react';
import { api, jd, today, yearStart, can, ROLE_LABEL, type Me, type Role } from '../api';
import { PartyPicker, DateRange, Stat, enterNext, useToast } from '../components';

const confirmDel = (what: string) => confirm(`حذف ${what}؟ سيُسجَّل الحذف باسمك في سجل التعديلات.`);

/* ---------------- الدعم والمسترد ---------------- */
export function Subsidies() {
  const toast = useToast();
  const [tab, setTab] = useState<'entry' | 'balances'>('entry');
  const [date, setDate] = useState(today());
  const [farmer, setFarmer] = useState<any>(null);
  const [kind, setKind] = useState<'support' | 'refund'>('support');
  const [amount, setAmount] = useState('');
  const [voucher, setVoucher] = useState('');
  const [receiver, setReceiver] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [balances, setBalances] = useState<any[]>([]);
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(today());
  const rAmount = useRef<HTMLInputElement>(null);

  const load = () => {
    api(`/subsidies?from=${from}&to=${to}${farmer ? '&farmer_id=' + farmer.id : ''}`).then(setRows);
    api('/subsidies/balances').then(setBalances);
  };
  useEffect(load, [from, to, farmer]);

  const save = async () => {
    if (!farmer || !Number(amount)) return toast.err('اختر المزارع وأدخل المبلغ');
    try {
      await api('/subsidies', { method: 'POST', body: {
        farmer_id: farmer.id, date, voucher_no: voucher || null, note: note || null,
        support: kind === 'support' ? Number(amount) : 0, refund: kind === 'refund' ? Number(amount) : 0,
        support_receiver: kind === 'support' ? receiver || null : null, refund_receiver: kind === 'refund' ? receiver || null : null,
      } });
      toast.ok('حُفظ'); setAmount(''); setVoucher(''); setReceiver(''); setNote(''); load();
    } catch (e: any) { toast.err(e.message); }
  };
  const del = async (id: number) => { if (confirmDel('هذه الحركة')) { await api('/subsidies/' + id, { method: 'DELETE' }); load(); } };
  const bal = farmer ? balances.find((b) => b.id === farmer.id)?.balance ?? 0 : null;

  return (
    <div className="stack">
      {toast.node}
      <div className="page-head"><div><h1>الدعم والمسترد</h1><div className="muted">سُلف تُصرف للمزارعين وتُسترد منهم، منفصلة عن حساب البيع</div></div></div>
      <div className="tabs no-print">
        <button className={tab === 'entry' ? 'on' : ''} onClick={() => setTab('entry')}>الحركات</button>
        <button className={tab === 'balances' ? 'on' : ''} onClick={() => setTab('balances')}>أرصدة الدعم</button>
      </div>
      {tab === 'entry' ? (
        <>
          <div className="card">
            <div className="row">
              <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
              <label className="f" style={{ flex: '2 1 220px' }}>المزارع<PartyPicker kind="farmers" value={farmer} onChange={setFarmer} autoFocus placeholder="الاسم أو الرقم" onEnter={() => rAmount.current?.focus()} /></label>
              <div className="seg">
                <button className={kind === 'support' ? 'on' : ''} onClick={() => setKind('support')}>دعم (صرف)</button>
                <button className={kind === 'refund' ? 'on' : ''} onClick={() => setKind('refund')}>مسترد (قبض)</button>
              </div>
              <label className="f" style={{ width: 120 }}>المبلغ<input ref={rAmount} className="num" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} /></label>
              <label className="f" style={{ width: 110 }}>رقم السند<input value={voucher} onChange={(e) => setVoucher(e.target.value)} /></label>
              <label className="f" style={{ width: 140 }}>{kind === 'support' ? 'المستلم' : 'الدافع'}<input value={receiver} onChange={(e) => setReceiver(e.target.value)} /></label>
              <label className="f" style={{ flex: '1 1 140px' }}>ملاحظات<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
              <button className="btn primary" onClick={save}>حفظ</button>
            </div>
            {bal !== null && <div className={'alert ' + (bal > 0 ? 'warn' : 'ok')} style={{ marginTop: 10 }}>رصيد دعم {farmer.name}: <b className="num">{jd(bal)}</b></div>}
          </div>
          <div className="row no-print"><DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} /></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>التاريخ</th><th>المزارع</th><th className="n">دعم</th><th className="n">مسترد</th><th>السند</th><th>المستلم/الدافع</th><th>ملاحظات</th><th></th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={8} className="empty">لا توجد حركات</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id}><td className="num">{r.date}</td><td>{r.farmer_id} - {r.farmer_name}</td><td className="n">{r.support ? jd(r.support) : ''}</td><td className="n">{r.refund ? jd(r.refund) : ''}</td>
                    <td>{r.voucher_no}</td><td>{r.support_receiver || r.refund_receiver}</td><td>{r.note}</td><td><button className="btn sm danger" onClick={() => del(r.id)}>حذف</button></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="grid g3"><Stat label="مزارعون عليهم دعم" value={balances.filter((b) => b.balance > 0).length} /><Stat label="إجمالي الدعم غير المسترد" value={jd(balances.reduce((s, b) => s + b.balance, 0))} tone="neg" /></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th className="n">الرقم</th><th>المزارع</th><th className="n">الدعم</th><th className="n">المسترد</th><th className="n">الرصيد</th></tr></thead>
              <tbody>{balances.map((b) => <tr key={b.id}><td className="n">{b.id}</td><td>{b.name}</td><td className="n">{jd(b.support)}</td><td className="n">{jd(b.refund)}</td><td className="n">{jd(b.balance)}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------------- الشيكات ---------------- */
export function Cheques() {
  const toast = useToast();
  const [status, setStatus] = useState<'pending' | 'cashed' | 'all'>('pending');
  const [rows, setRows] = useState<any[]>([]);
  const [f, setF] = useState({ number: '', amount: '', name: '', date: today(), note: '' });
  const load = () => api('/cheques?status=' + status).then(setRows);
  useEffect(() => { load(); }, [status]);
  const save = async () => {
    try { await api('/cheques', { method: 'POST', body: f }); toast.ok('أُضيف الشيك'); setF({ ...f, number: '', amount: '', name: '', note: '' }); load(); } catch (e: any) { toast.err(e.message); }
  };
  const cash = async (r: any) => { await api(`/cheques/${r.id}/cash`, { method: 'PUT', body: { cash_date: r.cash_date ? null : today() } }); load(); };
  const del = async (id: number) => { if (confirmDel('هذا الشيك')) { await api('/cheques/' + id, { method: 'DELETE' }); load(); } };
  const due = rows.filter((r) => !r.cash_date && r.date <= today());
  return (
    <div className="stack split-a">
      {toast.node}
      <div className="page-head"><div><h1>الشيكات</h1><div className="muted">تاريخ الشيك هو تاريخ الاستحقاق</div></div></div>
      <div className="card side-form">
        <div className="row">
          <label className="f" style={{ width: 110 }}>رقم الشيك<input className="num" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></label>
          <label className="f" style={{ width: 120 }}>المبلغ<input className="num" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          <label className="f" style={{ flex: '1 1 200px' }}>الاسم<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="f" style={{ width: 150 }}>تاريخ الاستحقاق<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="f" style={{ flex: '1 1 160px' }}>ملاحظات<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
          <button className="btn primary" onClick={save}>إضافة</button>
        </div>
      </div>
      <div className="row">
        <div className="seg">
          <button className={status === 'pending' ? 'on' : ''} onClick={() => setStatus('pending')}>غير مصروفة</button>
          <button className={status === 'cashed' ? 'on' : ''} onClick={() => setStatus('cashed')}>مصروفة</button>
          <button className={status === 'all' ? 'on' : ''} onClick={() => setStatus('all')}>الكل</button>
        </div>
        {status === 'pending' && due.length > 0 && <span className="alert warn" style={{ padding: '6px 12px' }}>{due.length} شيك مستحق اليوم أو قبله بمجموع {jd(due.reduce((s, r) => s + r.amount, 0))}</span>}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th className="n">الرقم</th><th>الاسم</th><th>الاستحقاق</th><th className="n">المبلغ</th><th>الحالة</th><th>ملاحظات</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="empty">لا توجد شيكات</td></tr>}
            {rows.map((r) => (
              <tr key={r.id}><td className="n">{r.number}</td><td>{r.name}</td><td className={'num ' + (!r.cash_date && r.date <= today() ? 'neg' : '')}>{r.date}</td><td className="n">{jd(r.amount)}</td>
                <td>{r.cash_date ? <span className="badge acc">صُرف {r.cash_date}</span> : <span className="badge">لم يُصرف</span>}</td><td>{r.note}</td>
                <td className="row" style={{ gap: 4 }}><button className="btn sm" onClick={() => cash(r)}>{r.cash_date ? 'إلغاء الصرف' : 'صرف'}</button><button className="btn sm danger" onClick={() => del(r.id)}>حذف</button></td></tr>
            ))}
          </tbody>
          {rows.length > 0 && <tfoot><tr><td colSpan={3}>المجموع ({rows.length})</td><td className="n">{jd(rows.reduce((s, r) => s + r.amount, 0))}</td><td colSpan={3}></td></tr></tfoot>}
        </table>
      </div>
    </div>
  );
}

/* ---------------- الخشب ---------------- */
export function Crates() {
  const toast = useToast();
  const [balances, setBalances] = useState<any[]>([]);
  const [returns, setReturns] = useState<any[]>([]);
  const [buyer, setBuyer] = useState<any>(null);
  const [qty, setQty] = useState('');
  const [date, setDate] = useState(today());
  const rQty = useRef<HTMLInputElement>(null);
  const load = () => { api('/crates/balances').then(setBalances); api(`/crates/returns?from=${date}&to=${date}`).then(setReturns); };
  useEffect(load, [date]);
  const save = async () => {
    if (!buyer || !Number(qty)) return toast.err('اختر المشتري وأدخل العدد');
    try { await api('/crates/returns', { method: 'POST', body: { buyer_id: buyer.id, qty: Number(qty), date } }); toast.ok('سُجّل الإرجاع'); setQty(''); setBuyer(null); load(); } catch (e: any) { toast.err(e.message); }
  };
  const del = async (id: number) => { if (confirmDel('هذا الإرجاع')) { await api('/crates/returns/' + id, { method: 'DELETE' }); load(); } };
  const owed = buyer ? balances.find((b) => b.id === buyer.id)?.balance ?? 0 : null;
  return (
    <div className="stack split-a">
      {toast.node}
      <div className="page-head"><div><h1>الخشب</h1><div className="muted">العبوات المستردة على المشترين. حدّد الأصناف التي عبواتها مستردة من الإعدادات.</div></div></div>
      <div className="card side-form">
        <div className="row">
          <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="f" style={{ flex: '2 1 240px' }}>المشتري<PartyPicker kind="buyers" value={buyer} onChange={setBuyer} autoFocus placeholder="الاسم أو الرقم" onEnter={() => rQty.current?.focus()} /></label>
          <label className="f" style={{ width: 130 }}>عدد العبوات المرجعة<input ref={rQty} className="num" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} /></label>
          <button className="btn primary" onClick={save}>تسجيل إرجاع</button>
        </div>
        {owed !== null && <div className={'alert ' + (owed > 0 ? 'warn' : 'ok')} style={{ marginTop: 10 }}>على {buyer.name}: <b className="num">{owed}</b> عبوة</div>}
      </div>
      <div className="grid g2">
        <div className="table-wrap">
          <table>
            <thead><tr><th>المشتري</th><th className="n">أخذ</th><th className="n">أرجع</th><th className="n">الباقي عليه</th></tr></thead>
            <tbody>
              {balances.length === 0 && <tr><td colSpan={4} className="empty">لا توجد عبوات مستحقة</td></tr>}
              {balances.map((b) => <tr key={b.id}><td>{b.id} - {b.name}</td><td className="n">{b.taken}</td><td className="n">{b.returned}</td><td className="n">{b.balance}</td></tr>)}
            </tbody>
          </table>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>إرجاعات {date}</th><th className="n">العدد</th><th></th></tr></thead>
            <tbody>
              {returns.length === 0 && <tr><td colSpan={3} className="empty">لا توجد إرجاعات</td></tr>}
              {returns.map((r) => <tr key={r.id}><td>{r.buyer_id} - {r.buyer_name}</td><td className="n">{r.qty}</td><td><button className="btn sm danger" onClick={() => del(r.id)}>حذف</button></td></tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ---------------- المصاريف ---------------- */
export function Expenses() {
  const toast = useToast();
  const [from, setFrom] = useState(today().slice(0, 8) + '01');
  const [to, setTo] = useState(today());
  const [rows, setRows] = useState<any[]>([]);
  const [f, setF] = useState({ date: today(), name: '', amount: '' });
  const load = () => api(`/expenses?from=${from}&to=${to}`).then(setRows);
  useEffect(() => { load(); }, [from, to]);
  const save = async () => {
    try { await api('/expenses', { method: 'POST', body: f }); toast.ok('أُضيف المصروف'); setF({ ...f, name: '', amount: '' }); load(); } catch (e: any) { toast.err(e.message); }
  };
  const del = async (id: number) => { if (confirmDel('هذا المصروف')) { await api('/expenses/' + id, { method: 'DELETE' }); load(); } };
  const byName = new Map<string, number>();
  for (const r of rows) byName.set(r.name, (byName.get(r.name) ?? 0) + r.amount);
  return (
    <div className="stack split-a">
      {toast.node}
      <div className="page-head"><div><h1>المصاريف</h1></div><button className="btn no-print" onClick={() => window.print()}>طباعة</button></div>
      <div className="card side-form no-print">
        <div className="row">
          <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="f" style={{ flex: '2 1 240px' }}>البيان<input autoFocus list="exp-names" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="مثال: كهرباء، أجرة محل" /></label>
          <datalist id="exp-names">{[...byName.keys()].map((n) => <option key={n} value={n} />)}</datalist>
          <label className="f" style={{ width: 130 }}>المبلغ<input className="num" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
          <button className="btn primary" onClick={save}>إضافة</button>
        </div>
      </div>
      <div className="row no-print"><DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} /></div>
      <div className="grid g2">
        <div className="table-wrap">
          <table>
            <thead><tr><th>التاريخ</th><th>البيان</th><th className="n">المبلغ</th><th className="no-print"></th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={4} className="empty">لا توجد مصاريف</td></tr>}
              {rows.map((r) => <tr key={r.id}><td className="num">{r.date}</td><td>{r.name}</td><td className="n">{jd(r.amount)}</td><td className="no-print"><button className="btn sm danger" onClick={() => del(r.id)}>حذف</button></td></tr>)}
            </tbody>
            {rows.length > 0 && <tfoot><tr><td colSpan={2}>المجموع</td><td className="n">{jd(rows.reduce((s, r) => s + r.amount, 0))}</td><td className="no-print"></td></tr></tfoot>}
          </table>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>حسب البيان</th><th className="n">المجموع</th></tr></thead>
            <tbody>{[...byName.entries()].sort((a, b) => b[1] - a[1]).map(([n, v]) => <tr key={n}><td>{n}</td><td className="n">{jd(v)}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ---------------- الصندوق ---------------- */
const CASH_LABEL: Record<string, string> = { capital: 'رأس المال', bank: 'البنك', cash: 'النقد', old_commission: 'كمسيون قديم', fees_paid: 'الرسوم المدفوعة', tax_paid: 'الضريبة المدفوعة' };
export function Cash() {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [from, setFrom] = useState(yearStart());
  const [to, setTo] = useState(today());
  const [f, setF] = useState({ kind: 'cash', amount: '', date: today(), note: '' });
  const load = () => api(`/cash?from=${from}&to=${to}`).then(setD);
  useEffect(() => { load(); }, [from, to]);
  const save = async () => {
    try { await api('/cash', { method: 'POST', body: f }); toast.ok('حُفظ'); setF({ ...f, amount: '', note: '' }); load(); } catch (e: any) { toast.err(e.message); }
  };
  const del = async (id: number) => { if (confirmDel('هذه الحركة')) { await api('/cash/' + id, { method: 'DELETE' }); load(); } };
  return (
    <div className="stack split-a">
      {toast.node}
      <div className="page-head"><div><h1>الصندوق</h1><div className="muted">رأس المال والبنك والنقد، والرسوم والضريبة المدفوعة للجهات الرسمية</div></div></div>
      {d && <div className="grid g3">{Object.keys(CASH_LABEL).map((k) => <Stat key={k} label={CASH_LABEL[k]} value={jd(d.totals[k])} />)}</div>}
      <div className="card side-form">
        <div className="row">
          <label className="f" style={{ width: 170 }}>النوع<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(CASH_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="f" style={{ width: 130 }}>المبلغ<input className="num" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
          <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
          <label className="f" style={{ flex: '1 1 200px' }}>ملاحظات<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && save()} /></label>
          <button className="btn primary" onClick={save}>حفظ</button>
        </div>
        <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>المبلغ السالب يعني سحباً (مثال: −500 من البنك).</div>
      </div>
      <div className="row"><DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} /></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>التاريخ</th><th>النوع</th><th className="n">المبلغ</th><th>ملاحظات</th><th></th></tr></thead>
          <tbody>
            {d?.rows.length === 0 && <tr><td colSpan={5} className="empty">لا توجد حركات</td></tr>}
            {d?.rows.map((r: any) => <tr key={r.id}><td className="num">{r.date}</td><td>{CASH_LABEL[r.kind]}</td><td className={'n ' + (r.amount < 0 ? 'neg' : '')}>{jd(r.amount)}</td><td>{r.note}</td><td><button className="btn sm danger" onClick={() => del(r.id)}>حذف</button></td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- الموظفون ---------------- */
const EMP_LABEL: Record<string, string> = { salary: 'راتب مستحق', advance: 'سلفة', payment: 'دفعة' };
export function Employees() {
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [sel, setSel] = useState<any>(null);
  const [entries, setEntries] = useState<any[]>([]);
  const [nf, setNf] = useState({ name: '', phone: '', start_date: today(), base_salary: '' });
  const [ef, setEf] = useState({ kind: 'advance', amount: '', date: today(), note: '' });
  const load = () => api('/employees').then((r: any[]) => { setRows(r); if (sel) setSel(r.find((x) => x.id === sel.id) ?? null); });
  useEffect(() => { load(); }, []);
  useEffect(() => { if (sel) api(`/employees/${sel.id}/entries`).then(setEntries); else setEntries([]); }, [sel?.id, rows]);
  const add = async () => {
    try { await api('/employees', { method: 'POST', body: nf }); toast.ok('أُضيف الموظف'); setNf({ ...nf, name: '', phone: '', base_salary: '' }); load(); } catch (e: any) { toast.err(e.message); }
  };
  const addEntry = async () => {
    try { await api(`/employees/${sel.id}/entries`, { method: 'POST', body: ef }); toast.ok('حُفظ'); setEf({ ...ef, amount: '', note: '' }); load(); } catch (e: any) { toast.err(e.message); }
  };
  const monthSalary = () => setEf({ ...ef, kind: 'salary', amount: String(sel.base_salary), note: 'راتب ' + today().slice(0, 7) });
  const toggle = async (e: any) => { await api('/employees/' + e.id, { method: 'PUT', body: { active: e.active ? 0 : 1 } }); load(); };
  const del = async (id: number) => { if (confirmDel('هذه الحركة')) { await api('/employee-entries/' + id, { method: 'DELETE' }); load(); } };
  return (
    <div className="stack split-a">
      {toast.node}
      <div className="page-head"><div><h1>الموظفون</h1><div className="muted">الرصيد = الرواتب المستحقة − السلف − الدفعات</div></div></div>
      <div className="card side-form">
        <div className="row">
          <label className="f" style={{ flex: '2 1 200px' }}>اسم الموظف<input value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} /></label>
          <label className="f" style={{ width: 140 }}>الهاتف<input className="num" value={nf.phone} onChange={(e) => setNf({ ...nf, phone: e.target.value })} /></label>
          <label className="f" style={{ width: 150 }}>بدء العمل<input type="date" value={nf.start_date} onChange={(e) => setNf({ ...nf, start_date: e.target.value })} /></label>
          <label className="f" style={{ width: 130 }}>الراتب الأساسي<input className="num" value={nf.base_salary} onChange={(e) => setNf({ ...nf, base_salary: e.target.value })} /></label>
          <button className="btn primary" onClick={add}>إضافة موظف</button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>الموظف</th><th>بدء العمل</th><th className="n">الراتب</th><th className="n">المستحق</th><th className="n">السلف</th><th className="n">المدفوع</th><th className="n">الرصيد له</th><th></th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="empty">لا يوجد موظفون</td></tr>}
            {rows.map((e) => (
              <tr key={e.id} className="click" style={sel?.id === e.id ? { background: 'var(--accent-soft)' } : !e.active ? { opacity: 0.55 } : undefined} onClick={() => setSel(e)}>
                <td>{e.name} {!e.active && <span className="badge">متوقف</span>}</td><td className="num">{e.start_date}</td><td className="n">{jd(e.base_salary)}</td>
                <td className="n">{jd(e.salary)}</td><td className="n">{jd(e.advance)}</td><td className="n">{jd(e.payment)}</td><td className={'n ' + (e.balance < 0 ? 'neg' : 'pos')}>{jd(e.balance)}</td>
                <td><button className="btn sm" onClick={(ev) => { ev.stopPropagation(); toggle(e); }}>{e.active ? 'إيقاف' : 'تفعيل'}</button></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {sel && (
        <div className="card">
          <h2>حركات {sel.name}</h2>
          <div className="row">
            <label className="f" style={{ width: 140 }}>النوع<select value={ef.kind} onChange={(e) => setEf({ ...ef, kind: e.target.value })}>{Object.entries(EMP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="f" style={{ width: 120 }}>المبلغ<input className="num" value={ef.amount} onChange={(e) => setEf({ ...ef, amount: e.target.value })} /></label>
            <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={ef.date} onChange={(e) => setEf({ ...ef, date: e.target.value })} /></label>
            <label className="f" style={{ flex: '1 1 160px' }}>ملاحظات<input value={ef.note} onChange={(e) => setEf({ ...ef, note: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && addEntry()} /></label>
            <button className="btn primary" onClick={addEntry}>حفظ</button>
            <button className="btn" onClick={monthSalary}>راتب هذا الشهر</button>
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead><tr><th>التاريخ</th><th>النوع</th><th className="n">المبلغ</th><th>ملاحظات</th><th></th></tr></thead>
              <tbody>
                {entries.length === 0 && <tr><td colSpan={5} className="empty">لا توجد حركات</td></tr>}
                {entries.map((x) => <tr key={x.id}><td className="num">{x.date}</td><td>{EMP_LABEL[x.kind]}</td><td className="n">{jd(x.amount)}</td><td>{x.note}</td><td><button className="btn sm danger" onClick={() => del(x.id)}>حذف</button></td></tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- المستخدمون ---------------- */
export function Users({ me }: { me: Me }) {
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [f, setF] = useState({ display_name: '', username: '', password: '', role: 'entry' as Role });
  const [reset, setReset] = useState<{ id: number; pw: string } | null>(null);
  const load = () => api('/users').then(setRows);
  useEffect(() => { load(); }, []);
  const add = async () => {
    try { await api('/users', { method: 'POST', body: f }); toast.ok('أُضيف المستخدم'); setF({ display_name: '', username: '', password: '', role: 'entry' }); load(); } catch (e: any) { toast.err(e.message); }
  };
  const update = async (id: number, body: any) => { try { await api('/users/' + id, { method: 'PUT', body }); load(); toast.ok('حُفظ'); } catch (e: any) { toast.err(e.message); } };
  return (
    <div className="stack">
      {toast.node}
      <div className="page-head"><div><h1>المستخدمون والصلاحيات</h1></div></div>
      <div className="card muted" style={{ fontSize: 14 }}>
        <b>مدخل بيانات:</b> البيع والتثبيت والقبض والتسديد والكشوف، بلا حذف ولا تعديل نسب.
        <b> محاسب:</b> كل ما سبق + الحذف وتعديل النسب والنتائج والدعم والشيكات والمصاريف والصندوق والموظفين.
        <b> صاحب العمل:</b> كل شيء + الإعدادات والمستخدمين وسجل التعديلات.
      </div>
      <div className="card">
        <div className="row">
          <label className="f" style={{ flex: '1 1 160px' }}>الاسم<input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></label>
          <label className="f" style={{ width: 150 }}>اسم المستخدم<input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></label>
          <label className="f" style={{ width: 150 }}>كلمة السر<input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
          <label className="f" style={{ width: 150 }}>الصلاحية<select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <button className="btn primary" onClick={add}>إضافة</button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الصلاحية</th><th>الحالة</th><th></th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td>{u.display_name} {u.id === me.id && <span className="badge acc">أنت</span>}</td><td>{u.username}</td>
                <td><select value={u.role} onChange={(e) => update(u.id, { role: e.target.value })}>{Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                <td>{u.active ? <span className="badge acc">فعّال</span> : <span className="badge">موقوف</span>}</td>
                <td className="row" style={{ gap: 4 }}>
                  <button className="btn sm" onClick={() => update(u.id, { active: u.active ? 0 : 1 })}>{u.active ? 'إيقاف' : 'تفعيل'}</button>
                  {reset?.id === u.id ? (
                    <>
                      <input type="password" placeholder="كلمة سر جديدة" value={reset!.pw} onChange={(e) => setReset({ id: u.id, pw: e.target.value })} style={{ width: 140 }} />
                      <button className="btn sm primary" onClick={() => { update(u.id, { password: reset!.pw }); setReset(null); }}>حفظ</button>
                    </>
                  ) : <button className="btn sm" onClick={() => setReset({ id: u.id, pw: '' })}>تغيير كلمة السر</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------------- سجل التعديلات ---------------- */
const TABLE_LABEL: Record<string, string> = { sale_lines: 'سطر بيع', buyer_payments: 'قبض', farmer_payouts: 'تسديد مزارع', intake_lines: 'تثبيت', farmers: 'مزارع', buyers: 'مشترٍ', settings: 'الإعدادات', users: 'مستخدم', subsidies: 'دعم', cheques: 'شيك', expenses: 'مصروف', cash_entries: 'صندوق', employees: 'موظف', employee_entries: 'حركة موظف', crate_returns: 'خشب', items: 'صنف' };
const ACTION_LABEL: Record<string, string> = { insert: 'إضافة', update: 'تعديل', delete: 'حذف', transfer: 'تحويل' };
export function Audit() {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [rows, setRows] = useState<any[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => { api(`/audit?from=${from}&to=${to}`).then((r: any[]) => setRows(r.filter((x) => x.action !== 'denied' && !String(x.after_json ?? '').includes('wrong_password')))); }, [from, to]);
  return (
    <div className="stack">
      <div className="page-head"><div><h1>سجل التعديلات</h1><div className="muted">كل حذف وتعديل مع اسم من قام به ووقته</div></div></div>
      <div className="row"><DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} /></div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>الوقت</th><th>المستخدم</th><th>الإجراء</th><th>على</th><th className="n">الرقم</th><th>التغيير (القديم ← الجديد)</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="empty">لا توجد تعديلات في هذه المدة</td></tr>}
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr className="click" onClick={() => setOpen(open === r.id ? null : r.id)}>
                  <td className="num">{r.at}</td><td>{r.user_name ?? '—'}</td>
                  <td><span className={'badge ' + (r.action === 'delete' ? '' : 'acc')} style={r.action === 'delete' ? { background: 'var(--danger-soft)', color: 'var(--danger)' } : undefined}>{ACTION_LABEL[r.action]}</span></td>
                  <td>{TABLE_LABEL[r.table_name] ?? r.table_name}</td><td className="n">{r.row_id}</td><td><ChangeList r={r} /></td>
                </tr>
                {open === r.id && (
                  <tr><td colSpan={6} style={{ whiteSpace: 'pre-wrap', fontSize: 12, direction: 'ltr', textAlign: 'left' }}>
                    {r.before_json && <div><b>قبل:</b> {r.before_json}</div>}
                    {r.after_json && <div><b>بعد:</b> {r.after_json}</div>}
                  </td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export { can };
