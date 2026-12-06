import { useState } from 'react';
import { api, setToken, type Me } from '../api';
import { Logo } from '../icons';

/** إعداد أول تشغيل: بيانات الشركة ثم حساب صاحب العمل */
export function Setup({ needCompany, onDone }: { needCompany: boolean; onDone: (me: Me) => void }) {
  const [step, setStep] = useState(needCompany ? 1 : 2);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [c, setC] = useState({
    shop_title: '', business_type: 'تجارة وكمسيون خضار وفواكه', market_place: '', phone1: '', phone2: '', office_phone: '', fax: '',
    commission: '6', buyer_fee: '2', tax: '16', import_fee: '4', porterage: '0.01', paper_size: 'A4' as 'A4' | 'A5',
  });
  const [o, setO] = useState({ display_name: '', username: '', password: '', password2: '' });
  const set = (k: keyof typeof c) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setC({ ...c, [k]: e.target.value });

  const next = () => {
    if (!c.shop_title.trim()) return setErr('اكتب اسم الشركة');
    setErr(''); setStep(2);
  };
  const finish = async () => {
    if (!o.display_name.trim() || !o.username.trim()) return setErr('اكتب الاسم واسم المستخدم');
    if (o.password.length < 6) return setErr('كلمة السر 6 أحرف على الأقل');
    if (o.password !== o.password2) return setErr('كلمتا السر غير متطابقتين');
    setErr(''); setBusy(true);
    try {
      const company = needCompany ? {
        shop_title: c.shop_title.trim(), business_type: c.business_type, market_place: c.market_place,
        phone1: c.phone1, phone2: c.phone2, office_phone: c.office_phone, fax: c.fax,
        default_commission: Number(c.commission) / 100, default_buyer_fee: Number(c.buyer_fee) / 100,
        tax_rate: Number(c.tax) / 100, import_fee_rate: Number(c.import_fee) / 100,
        porterage_rate: Number(c.porterage), paper_size: c.paper_size,
      } : undefined;
      const r: any = await api('/setup', { method: 'POST', body: { company, owner: { display_name: o.display_name, username: o.username, password: o.password } } });
      setToken(r.token);
      onDone(r.user);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="center-screen">
      <div className="card auth-card" style={{ maxWidth: 640 }}>
        <div className="brand" style={{ padding: '0 0 16px', marginBottom: 16 }}><Logo size={46} /><div><b>ميزان</b><small>برنامج كمسيون الخضار والفواكه</small></div></div>
        <h1>{needCompany ? 'أهلاً بك — إعداد البرنامج' : 'إنشاء حساب صاحب العمل'}</h1>
        {needCompany && <div className="muted" style={{ marginBottom: 14 }}>الخطوة {step} من 2 · {step === 1 ? 'بيانات الشركة' : 'حساب صاحب العمل'}</div>}
        {step === 1 ? (
          <div className="stack">
            <label className="f">اسم الشركة (يظهر على الفواتير)<input autoFocus value={c.shop_title} onChange={set('shop_title')} /></label>
            <div className="grid g2">
              <label className="f">نوع العمل<input value={c.business_type} onChange={set('business_type')} /></label>
              <label className="f">المكان<input value={c.market_place} onChange={set('market_place')} placeholder="مثال: سوق الخضار المركزي" /></label>
            </div>
            <div className="grid g4">
              <label className="f">خلوي 1<input className="num" value={c.phone1} onChange={set('phone1')} /></label>
              <label className="f">خلوي 2<input className="num" value={c.phone2} onChange={set('phone2')} /></label>
              <label className="f">مكتب<input className="num" value={c.office_phone} onChange={set('office_phone')} /></label>
              <label className="f">فاكس<input className="num" value={c.fax} onChange={set('fax')} /></label>
            </div>
            <h2 style={{ marginTop: 8 }}>النسب (يمكن تعديلها لاحقاً)</h2>
            <div className="grid g3">
              <label className="f">كمسيون المزارع %<input className="num" value={c.commission} onChange={set('commission')} /></label>
              <label className="f">رسوم المشتري %<input className="num" value={c.buyer_fee} onChange={set('buyer_fee')} /></label>
              <label className="f">ضريبة على العمولة %<input className="num" value={c.tax} onChange={set('tax')} /></label>
              <label className="f">رسوم المستورد %<input className="num" value={c.import_fee} onChange={set('import_fee')} /></label>
              <label className="f">العتالة لكل عبوة (دينار)<input className="num" value={c.porterage} onChange={set('porterage')} /></label>
              <label className="f">ورق الطباعة
                <select value={c.paper_size} onChange={set('paper_size')}><option value="A4">A4</option><option value="A5">A5</option></select>
              </label>
            </div>
            {err && <div className="alert err">{err}</div>}
            <div className="row"><span className="spacer" /><button className="btn primary" onClick={next}>التالي</button></div>
          </div>
        ) : (
          <div className="stack">
            <div className="muted">صاحب العمل يملك كل الصلاحيات، ومنه تُضاف حسابات الموظفين.</div>
            <label className="f">الاسم<input autoFocus value={o.display_name} onChange={(e) => setO({ ...o, display_name: e.target.value })} /></label>
            <label className="f">اسم المستخدم (للدخول)<input value={o.username} onChange={(e) => setO({ ...o, username: e.target.value })} /></label>
            <div className="grid g2">
              <label className="f">كلمة السر<input type="password" value={o.password} onChange={(e) => setO({ ...o, password: e.target.value })} /></label>
              <label className="f">تأكيد كلمة السر<input type="password" value={o.password2} onChange={(e) => setO({ ...o, password2: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && finish()} /></label>
            </div>
            {err && <div className="alert err">{err}</div>}
            <div className="row">
              {needCompany && <button className="btn" onClick={() => setStep(1)}>رجوع</button>}
              <span className="spacer" />
              <button className="btn primary" disabled={busy} onClick={finish}>إنهاء الإعداد</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** تسجيل الدخول */
export function Login({ title, onDone }: { title: string; onDone: (me: Me) => void }) {
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const go = async () => {
    setErr('');
    try {
      const r: any = await api('/login', { method: 'POST', body: { username: u, password: p } });
      setToken(r.token);
      onDone(r.user);
    } catch (e: any) { setErr(e.message); setP(''); }
  };
  return (
    <div className="center-screen">
      <div className="card auth-card">
        <div className="brand" style={{ padding: '0 0 16px', marginBottom: 18 }}>
          <Logo size={46} />
          <div><b>ميزان</b><small>{title || 'كمسيون خضار وفواكه'}</small></div>
        </div>
        <h1 style={{ fontSize: 19 }}>تسجيل الدخول</h1>
        <p className="muted" style={{ margin: '0 0 16px', fontSize: 13 }}>أدخل اسم المستخدم وكلمة السر</p>
        <div className="stack">
          <label className="f">اسم المستخدم<input autoFocus value={u} onChange={(e) => setU(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} /></label>
          <label className="f">كلمة السر<input type="password" value={p} onChange={(e) => setP(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} /></label>
          {err && <div className="alert err">{err}</div>}
          <button className="btn primary" onClick={go} style={{ minHeight: 42 }}>دخول</button>
        </div>
      </div>
    </div>
  );
}
