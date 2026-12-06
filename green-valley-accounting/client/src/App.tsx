import { useEffect, useState } from 'react';
import { api, can, setToken, hasToken, setUnauthorizedHandler, ROLE_LABEL, type Me, type Role } from './api';
import Sales from './pages/Sales';
import Intake from './pages/Intake';
import { Receipts, Payouts } from './pages/Cash';
import { Statement, Collection, Entitlements, Results, Invoices, InvoiceView } from './pages/Reports';
import { Parties, Settings } from './pages/Admin';
import { Subsidies, Cheques, Crates, Expenses, Cash, Employees, Users, Audit } from './pages/Sections';
import { Setup, Login } from './pages/Auth';
import { Home } from './pages/Menu';
import { Posting, Leftover, Daybook } from './pages/Daily';
import { useToast } from './components';

type Page =
  | 'home' | 'sales' | 'intake' | 'receipts' | 'payouts' | 'crates'
  | 'buyerStmt' | 'farmerStmt' | 'collection' | 'entitlements' | 'invoices' | 'results'
  | 'subsidies' | 'cheques' | 'expenses' | 'cash' | 'employees'
  | 'farmers' | 'buyers' | 'settings' | 'users' | 'audit' | 'invoice'
  | 'posting' | 'leftover' | 'daybook' | 'edits';

const NAV: { group: string; items: { id: Page; label: string; key?: string; min?: Role }[] }[] = [
  { group: 'العمل اليومي', items: [
    { id: 'home', label: 'الرئيسية' },
    { id: 'sales', label: 'شاشة البيع', key: 'F2' },
    { id: 'intake', label: 'تثبيت البضاعة', key: 'F3' },
    { id: 'receipts', label: 'القبض من المشترين', key: 'F4' },
    { id: 'payouts', label: 'تسديد المزارعين', key: 'F6' },
    { id: 'crates', label: 'الخشب' },
    { id: 'daybook', label: 'مراجعة اليومية' },
    { id: 'posting', label: 'ترحيل البيانات', min: 'accountant' },
    { id: 'edits', label: 'لوحة التعديلات', min: 'accountant' },
  ] },
  { group: 'الكشوف والتقارير', items: [
    { id: 'buyerStmt', label: 'كشف حساب مشترٍ', key: 'F7' },
    { id: 'farmerStmt', label: 'كشف حساب مزارع', key: 'F8' },
    { id: 'collection', label: 'كشف التحصيل' },
    { id: 'entitlements', label: 'استحقاقات المزارعين' },
    { id: 'invoices', label: 'فواتير المزارعين' },
    { id: 'leftover', label: 'كشف البيات' },
    { id: 'results', label: 'النتائج', min: 'accountant' },
  ] },
  { group: 'المحاسبة', items: [
    { id: 'subsidies', label: 'الدعم والمسترد', min: 'accountant' },
    { id: 'cheques', label: 'الشيكات', min: 'accountant' },
    { id: 'expenses', label: 'المصاريف', min: 'accountant' },
    { id: 'cash', label: 'الصندوق', min: 'accountant' },
    { id: 'employees', label: 'الموظفون', min: 'accountant' },
  ] },
  { group: 'البيانات', items: [
    { id: 'farmers', label: 'المزارعون' },
    { id: 'buyers', label: 'المشترون' },
    { id: 'settings', label: 'الإعدادات', min: 'owner' },
    { id: 'users', label: 'المستخدمون', min: 'owner' },
    { id: 'audit', label: 'سجل التعديلات', min: 'owner' },
  ] },
];

type Boot = { state: 'loading' } | { state: 'setup'; needCompany: boolean } | { state: 'login'; title: string } | { state: 'app' };

export default function App() {
  const [boot, setBoot] = useState<Boot>({ state: 'loading' });
  const [me, setMe] = useState<Me | null>(null);
  const [settings, setSettings] = useState<any>(null);
  const [page, setPage] = useState<Page>('home');
  const [party, setParty] = useState<any>(null);
  const [inv, setInv] = useState<{ farmerId: number; invoiceNo: number; back: Page } | null>(null);
  const toast = useToast();

  const start = async () => {
    const st: any = await api('/setup/status');
    if (!st.setup_done || !st.has_users) return setBoot({ state: 'setup', needCompany: !st.setup_done });
    if (hasToken()) {
      try { setMe(await api<Me>('/me')); return setBoot({ state: 'app' }); } catch { /* انتهت الجلسة */ }
    }
    setBoot({ state: 'login', title: st.shop_title });
  };
  useEffect(() => {
    setUnauthorizedHandler(() => { setMe(null); start(); });
    start().catch(() => setBoot({ state: 'login', title: '' }));
  }, []);
  useEffect(() => {
    if (boot.state === 'app') api('/settings').then(setSettings);
  }, [boot.state, page]);

  const items = NAV.flatMap((g) => g.items).filter((i) => !i.min || can(me, i.min));
  useEffect(() => {
    if (boot.state !== 'app') return;
    const onKey = (e: KeyboardEvent) => {
      const hit = items.find((i) => i.key === e.key);
      if (hit) { e.preventDefault(); setParty(null); setPage(hit.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [boot.state, me]);

  if (boot.state === 'loading') return <div className="center-screen muted">جارٍ التحميل…</div>;
  if (boot.state === 'setup') return <Setup needCompany={boot.needCompany} onDone={(u) => { setMe(u); setBoot({ state: 'app' }); }} />;
  if (boot.state === 'login') return <Login title={boot.title} onDone={(u) => { setMe(u); setPage('home'); setBoot({ state: 'app' }); }} />;

  const go = (p: Page) => { setParty(null); setPage(p); };
  const openInvoice = (farmerId: number, invoiceNo: number) => { setInv({ farmerId, invoiceNo, back: page }); setPage('invoice'); };
  const logout = async () => { try { await api('/logout', { method: 'POST' }); } catch { /* */ } setToken(null); setMe(null); start(); };
  const changePw = async () => {
    const pw = prompt('كلمة السر الجديدة (6 أحرف على الأقل):');
    if (!pw) return;
    try { await api('/me/password', { method: 'PUT', body: { password: pw } }); toast.ok('تغيّرت كلمة السر'); } catch (e: any) { toast.err(e.message); }
  };
  const title = settings?.shop_title || 'برنامج الكمسيون';

  return (
    <div className="app">
      {toast.node}
      <aside className="side no-print">
        <div className="brand"><div className="logo">{title.trim().charAt(0)}</div><div><b>{title}</b><small>{settings?.business_type || 'كمسيون خضار وفواكه'}</small></div></div>
        <nav className="nav">
          {NAV.map((g) => {
            const shown = g.items.filter((i) => !i.min || can(me, i.min));
            if (!shown.length) return null;
            return (
              <div key={g.group}>
                <div className="nav-group">{g.group}</div>
                {shown.map((i) => (
                  <button key={i.id} className={page === i.id ? 'active' : ''} onClick={() => go(i.id)}>
                    {i.label}{i.key && <kbd>{i.key}</kbd>}
                  </button>
                ))}
              </div>
            );
          })}
        </nav>
        {me && (
          <div className="user-box">
            <b>{me.display_name}</b>
            <span className="muted">{ROLE_LABEL[me.role]}</span>
            <div className="row" style={{ marginTop: 8, gap: 6 }}>
              <button className="btn sm" onClick={changePw}>كلمة السر</button>
              <button className="btn sm" onClick={logout}>خروج</button>
            </div>
          </div>
        )}
      </aside>
      <main className="main">
        {page === 'home' && me && <Home me={me} go={(p) => go(p as Page)} />}
        {page === 'posting' && can(me, 'accountant') && me && <Posting me={me} />}
        {page === 'leftover' && <Leftover settings={settings} />}
        {page === 'daybook' && me && <Daybook me={me} editable={false} settings={settings} />}
        {page === 'edits' && can(me, 'accountant') && me && <Daybook key="edits" me={me} editable settings={settings} />}
        {page === 'sales' && <Sales onOpenInvoice={openInvoice} canDelete={can(me, 'accountant')} />}
        {page === 'intake' && <Intake />}
        {page === 'receipts' && <Receipts canDelete={can(me, 'accountant')} />}
        {page === 'payouts' && <Payouts canDelete={can(me, 'accountant')} />}
        {page === 'crates' && <Crates />}
        {page === 'buyerStmt' && <Statement kind="buyer" initial={party} settings={settings} />}
        {page === 'farmerStmt' && <Statement kind="farmer" initial={party} settings={settings} />}
        {page === 'collection' && <Collection settings={settings} onOpen={(b) => { setParty(b); setPage('buyerStmt'); }} />}
        {page === 'entitlements' && <Entitlements settings={settings} onOpen={(f) => { setParty(f); setPage('farmerStmt'); }} />}
        {page === 'invoices' && <Invoices onOpen={openInvoice} />}
        {page === 'results' && can(me, 'accountant') && <Results settings={settings} />}
        {page === 'subsidies' && can(me, 'accountant') && <Subsidies />}
        {page === 'cheques' && can(me, 'accountant') && <Cheques />}
        {page === 'expenses' && can(me, 'accountant') && <Expenses />}
        {page === 'cash' && can(me, 'accountant') && <Cash />}
        {page === 'employees' && can(me, 'accountant') && <Employees />}
        {page === 'farmers' && <Parties kind="farmers" canEdit={can(me, 'accountant')} />}
        {page === 'buyers' && <Parties kind="buyers" canEdit={can(me, 'accountant')} />}
        {page === 'settings' && can(me, 'owner') && <Settings />}
        {page === 'users' && can(me, 'owner') && me && <Users me={me} />}
        {page === 'audit' && can(me, 'owner') && <Audit />}
        {page === 'invoice' && inv && <InvoiceView farmerId={inv.farmerId} invoiceNo={inv.invoiceNo} onBack={() => setPage(inv.back)} />}
      </main>
    </div>
  );
}
