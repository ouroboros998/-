import { useEffect, useState } from 'react';
import { api, jd, today, getYear, setYear } from '../api';
import { Stat, useToast } from '../components';
import { Icon } from '../icons';

/** السنوات والأرشيف: التفريغ السنوي، وفتح أي سنة قديمة للمراجعة والتعديل */
export function Years() {
  const toast = useToast();
  const [info, setInfo] = useState<any>(null);
  const [pv, setPv] = useState<any>(null);
  const [pw, setPw] = useState('');
  const [openDate, setOpenDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const active = getYear();

  const load = () => {
    api('/years').then(setInfo);
    if (!active) api('/years/preview').then(setPv).catch(() => setPv(null));
  };
  useEffect(load, []);

  const close = async () => {
    if (!pv) return;
    if (!confirm(`رح تنحفظ سنة ${pv.year} كاملة بالأرشيف، وبعدها بتتفرّغ الحركات وبتبلش سنة جديدة بالأرصدة المدوّرة والبيات. متأكد؟`)) return;
    setBusy(true);
    try {
      const r: any = await api('/years/close', { method: 'POST', body: { password: pw, opening_date: openDate } });
      toast.ok(`انحفظت سنة ${r.archived} بالأرشيف وبلشت سنة ${r.newYear}`);
      setPw(''); load();
    } catch (e: any) { toast.err(e.message); } finally { setBusy(false); }
  };

  if (!info) return null;
  return (
    <div className="stack split-a">
      {toast.node}
      <div className="grid g4">
        <Stat label="السنة الحالية" value={info.current} icon="calendar" />
        <Stat label="سنوات بالأرشيف" value={info.archives.length} icon="box" />
        <Stat label="ديون المشترين المدوّرة" value={pv ? jd(pv.buyers.total) : '—'} sub={pv ? `${pv.buyers.count} مشترٍ` : undefined} icon="users" />
        <Stat label="مستحق المزارعين المدوّر" value={pv ? jd(pv.farmers.total) : '—'} sub={pv ? `${pv.farmers.count} مزارع` : undefined} icon="leaf" />
      </div>

      <div className="table-wrap">
        <div className="sec-t"><h2>الأرشيف</h2><span className="muted" style={{ fontSize: 12.5 }}>كل سنة مفرّغة بتنفتح وبتتعدّل، والشغل اليومي بيضل على السنة الحالية</span></div>
        <table>
          <thead><tr><th>السنة</th><th>آخر تعديل</th><th className="n">الحجم</th><th></th></tr></thead>
          <tbody>
            <tr className={!active ? 'row-on' : ''}>
              <td><b>{info.current}</b> <span className="badge acc">الحالية</span></td><td></td><td></td>
              <td>{active ? <button className="btn sm primary" onClick={() => setYear('')}>رجوع للسنة الحالية</button> : <span className="badge good">مفتوحة</span>}</td>
            </tr>
            {info.archives.length === 0 && <tr><td colSpan={4} className="empty">لسا ما في سنوات بالأرشيف. أول تفريغ سنوي بيحفظ السنة هون.</td></tr>}
            {info.archives.map((a: any) => (
              <tr key={a.year} className={active === a.year ? 'row-on' : ''}>
                <td><b>{a.year}</b> <span className="badge">أرشيف</span></td>
                <td className="num">{a.modified.slice(0, 16).replace('T', ' ')}</td>
                <td className="n">{(a.size / 1048576).toFixed(1)} MB</td>
                <td>{active === a.year ? <span className="badge warn">مفتوحة الآن</span> : <button className="btn sm" onClick={() => setYear(a.year)}>فتح ومراجعة</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card side-form">
        <div className="form-title"><span className="step teal"><Icon name="lock" size={13} /></span>التفريغ السنوي</div>
        {active ? (
          <div className="alert warn">إنت فاتح أرشيف سنة {active}. التفريغ بيصير من السنة الحالية بس.</div>
        ) : pv && (
          <div className="row">
            <div className="muted" style={{ fontSize: 12.5 }}>زي ما كنتوا تعملوا بالبرنامج القديم: نسخة كاملة من سنة <b>{pv.year}</b> بتنحفظ بالأرشيف وبتضل مرجع تفتحه وتعدّل عليه، وهاي النسخة بتتفرّغ للسنة الجديدة.</div>
            <div className="mini" style={{ border: 0, padding: 0 }}>
              <div>مشترين عليهم رصيد <b className="num">{pv.buyers.count}</b></div>
              <div>مزارعين إلهم رصيد <b className="num">{pv.farmers.count}</b></div>
              <div>بيات ينتقل <b className="num">{pv.stock.boxes} عبوة ({pv.stock.lines} صنف)</b></div>
              <div>دعم، خشب، موظفين <b className="num">{pv.subsidies} · {pv.crates} · {pv.employees}</b></div>
              <div>شيكات لسا ما انصرفت <b className="num">{pv.cheques}</b></div>
              <div>آخر رقم فاتورة (الترقيم بيكمل) <b className="num">{pv.lastInvoice}</b></div>
            </div>
            <label className="f">تاريخ الأرصدة المدوّرة<input type="date" value={openDate} onChange={(e) => setOpenDate(e.target.value)} /></label>
            <label className="f">كلمة السر للتأكيد<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && close()} /></label>
            <button className="btn primary" disabled={busy || pv.exists} onClick={close}>{busy ? 'جاري التفريغ…' : `تفريغ سنة ${pv.year}`}</button>
            {pv.exists && <div className="alert err">في أرشيف لسنة {pv.year} من قبل.</div>}
          </div>
        )}
      </div>
    </div>
  );
}

/** جلب البيانات من البرنامج القديم (ملف Access) */
export function LegacyImport() {
  const toast = useToast();
  const [path, setPath] = useState('');
  const [mode, setMode] = useState<'current' | 'archive'>('current');
  const [year, setYr] = useState(String(Number(today().slice(0, 4)) - 1));
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<any>(null);
  const run = async () => {
    if (!path.trim()) return toast.err('اكتب مسار ملف البرنامج القديم');
    if (mode === 'current' && !confirm('البيانات الحالية رح تنحفظ نسخة احتياطية، وبعدين بتنستبدل ببيانات الملف القديم. متأكد؟')) return;
    setBusy(true); setRes(null);
    try { const r = await api('/legacy/import', { method: 'POST', body: { path, mode, year } }); setRes(r); toast.ok('انجلبت البيانات'); }
    catch (e: any) { toast.err(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="stack split-a">
      {toast.node}
      <div className="card">
        <h2>كيف بيصير الجلب</h2>
        <ol className="steps-list">
          <li>ميزان بيقرأ ملف البرنامج القديم <b>للقراءة بس</b>، والملف الأصلي ما بيتعدّل.</li>
          <li>بيجيب المزارعين والمشترين والأصناف والمزارع، وكل اليومية: البيع والقبض والسحب والتثبيت والدعم.</li>
          <li>بيطابق كل فاتورة مع الخام والصافي اللي حسبهم البرنامج القديم، وبيعطيك النتيجة.</li>
          <li><b>كسنة حالية:</b> بتنحفظ نسخة احتياطية من بياناتك، وبعدين بتنستبدل. <b>كأرشيف:</b> بتنحفظ سنة لحالها بتفتحها من «السنوات والأرشيف».</li>
        </ol>
        <div className="muted" style={{ fontSize: 12.5 }}>لازم يكون «Microsoft Access Database Engine» منزّل على الجهاز (بيجي مع Office). وسكّر البرنامج القديم قبل الجلب.</div>
        {res && (
          <div className="alert ok" style={{ marginTop: 12 }}>
            <b>تم الجلب {res.mode === 'archive' ? `كأرشيف سنة ${res.year}` : 'للسنة الحالية'}.</b>
            <div>بيع: <b className="num">{res.counts?.sale}</b> · قبض: <b className="num">{res.counts?.payment}</b> · سحب: <b className="num">{res.counts?.payout}</b> · تثبيت: <b className="num">{res.counts?.intake}</b></div>
            <div>المطابقة: <b className="num">{res.checked}</b> فاتورة · الخام مختلف: <b className="num">{res.grossMismatch}</b> · الصافي مختلف: <b className="num">{res.netMismatch}</b></div>
            {res.netMismatch > 0 && <div className="muted">فرق الصافي غالباً من أجور انعدّلت بالبرنامج القديم بعد آخر ترحيل.</div>}
          </div>
        )}
      </div>
      <div className="card side-form">
        <div className="form-title"><span className="step teal"><Icon name="upload" size={13} /></span>جلب من البرنامج القديم</div>
        <div className="row">
          <label className="f">مسار الملف<input value={path} onChange={(e) => setPath(e.target.value)} placeholder="D:\الوادي الأخضر 2025.mdb" style={{ direction: 'ltr' }} /></label>
          <div className="seg"><button className={mode === 'current' ? 'on' : ''} onClick={() => setMode('current')}>كسنة حالية</button><button className={mode === 'archive' ? 'on' : ''} onClick={() => setMode('archive')}>كأرشيف</button></div>
          {mode === 'archive' && <label className="f">سنة الأرشيف<input className="num" value={year} onChange={(e) => setYr(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>}
          <button className="btn primary" disabled={busy} onClick={run}>{busy ? 'جاري الجلب… (ممكن ياخد دقائق)' : 'جلب البيانات'}</button>
        </div>
      </div>
    </div>
  );
}
