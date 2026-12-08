import { useEffect, useMemo, useState } from 'react';
import { api, can, getYear, setYear, setToken, hasToken, setUnauthorizedHandler, ROLE_LABEL, today, type Me } from './api';
import Sales from './pages/Sales';
import Intake from './pages/Intake';
import { Receipts, Payouts } from './pages/Cash';
import { Statement, Collection, Entitlements, Results, Invoices, InvoiceView } from './pages/Reports';
import { Parties, Settings } from './pages/Admin';
import { Subsidies, Cheques, Crates, Expenses, Cash, Employees, Users, Audit } from './pages/Sections';
import { Posting, Leftover, Daybook } from './pages/Daily';
import { Setup, Login } from './pages/Auth';
import { Dashboard, SECTIONS, SEPARATOR_BEFORE, type Tab } from './pages/Menu';
import { useToast } from './components';
import { Years, LegacyImport } from './pages/Years';
import { ReportPage, PrintIndex, MoveBuyers } from './pages/Kashf';
import { EditsPanel, Transfers, Overlaps, Attempts } from './pages/Edits';
import { Icon, Logo, Avatar } from './icons';

type Boot = { state: 'loading' } | { state: 'setup'; needCompany: boolean } | { state: 'login'; title: string } | { state: 'app' };

export default function App() {
  const [boot, setBoot] = useState<Boot>({ state: 'loading' });
  const [me, setMe] = useState<Me | null>(null);
  const [settings, setSettings] = useState<any>(null);
  const [sectionId, setSectionId] = useState('dashboard');
  const [tabIdx, setTabIdx] = useState(0);
  const [party, setParty] = useState<any>(null);
  const [inv, setInv] = useState<{ farmerId: number; invoiceNo: number } | null>(null);
  const [now, setNow] = useState(new Date());
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<'auto' | 'light' | 'dark'>(() => { try { return (localStorage.getItem('mizan_theme') as any) || 'auto'; } catch { return 'auto'; } });
  useEffect(() => {
    if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('mizan_theme', theme); } catch { /* */ }
  }, [theme]);
  const THEME_NEXT = { auto: 'light', light: 'dark', dark: 'auto' } as const;
  const THEME_LABEL = { auto: 'تلقائي حسب ويندوز', light: 'فاتح', dark: 'غامق' };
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
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { if (boot.state === 'app') api('/settings').then(setSettings).catch(() => {}); }, [boot.state, sectionId]);

  // الأقسام والتبويبات المسموحة لهذا المستخدم
  const sections = useMemo(() => SECTIONS
    .filter((s) => !s.min || can(me, s.min))
    .map((s) => ({ ...s, tabs: s.tabs.filter((t) => !t.min || can(me, t.min)) }))
    .filter((s) => s.tabs.length), [me]);
  const section = sections.find((s) => s.id === sectionId) ?? sections[0];
  const tab: Tab | undefined = section?.tabs[Math.min(tabIdx, section.tabs.length - 1)];

  const go = (id: string, t = 0, p: any = null) => { setMenuOpen(false); setInv(null); setParty(p); setSectionId(id); setTabIdx(t); };

  // اختصارات المفاتيح: F2 البيع، F3 التثبيت، F4 القبض، F6 التسديد، F7/F8 الكشوف، Esc للوحة التحكم
  useEffect(() => {
    if (boot.state !== 'app') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && inv) { setInv(null); return; }
      for (const s of sections) {
        const i = s.tabs.findIndex((t) => t.key === e.key);
        if (i >= 0) { e.preventDefault(); go(s.id, i); return; }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [boot.state, sections, inv]);

  if (boot.state === 'loading') return <div className="center-screen muted">جارٍ التحميل…</div>;
  if (boot.state === 'setup') return <Setup needCompany={boot.needCompany} onDone={(u) => { setMe(u); setBoot({ state: 'app' }); }} />;
  if (boot.state === 'login') return <Login title={boot.title} onDone={(u) => { setMe(u); go('dashboard'); setBoot({ state: 'app' }); }} />;
  if (!me || !section || !tab) return null;

  const openInvoice = (farmerId: number, invoiceNo: number) => setInv({ farmerId, invoiceNo });
  const logout = async () => { try { await api('/logout', { method: 'POST' }); } catch { /* */ } setToken(null); setMe(null); start(); };
  const changePw = async () => {
    const pw = prompt('كلمة السر الجديدة (6 أحرف على الأقل):');
    if (!pw) return;
    try { await api('/me/password', { method: 'PUT', body: { password: pw } }); toast.ok('تغيّرت كلمة السر'); } catch (e: any) { toast.err(e.message); }
  };
  const openBuyer = (b: any) => go('buyers', 0, b);
  const openFarmer = (f: any) => go('farmers', 1, f);

  const page = (t: Tab) => {
    if (t.page.startsWith('report:')) return <ReportPage key={t.page} id={t.page.slice(7)} settings={settings} />;
    switch (t.page) {
      case 'dashboard': return <Dashboard me={me} go={go} openInvoice={openInvoice} />;
      case 'sales': return <Sales onOpenInvoice={openInvoice} canDelete={can(me, 'accountant')} />;
      case 'intake': return <Intake />;
      case 'receipts': return <Receipts canDelete={can(me, 'accountant')} />;
      case 'payouts': return <Payouts canDelete={can(me, 'accountant')} />;
      case 'crates': return <Crates />;
      case 'buyerStmt': return <Statement kind="buyer" initial={party} settings={settings} />;
      case 'farmerStmt': return <Statement kind="farmer" initial={party} settings={settings} />;
      case 'collection': return <Collection settings={settings} onOpen={openBuyer} />;
      case 'entitlements': return <Entitlements settings={settings} onOpen={openFarmer} />;
      case 'invoices': return <Invoices onOpen={openInvoice} />;
      case 'results': return <Results settings={settings} />;
      case 'subsidies': return <Subsidies />;
      case 'cheques': return <Cheques />;
      case 'expenses': return <Expenses />;
      case 'cash': return <Cash />;
      case 'employees': return <Employees />;
      case 'farmers': return <Parties kind="farmers" canEdit={can(me, 'accountant')} />;
      case 'buyers': return <Parties kind="buyers" canEdit={can(me, 'accountant')} />;
      case 'settings': return <Settings />;
      case 'users': return <Users me={me} />;
      case 'years': return <Years />;
      case 'import': return <LegacyImport />;
      case 'editsPanel': return <EditsPanel />;
      case 'printIndex': return <PrintIndex settings={settings} onOpen={openInvoice} />;
      case 'moveBuyers': return <MoveBuyers />;
      case 'transfers': return <Transfers />;
      case 'overlaps': return <Overlaps onOpen={openInvoice} />;
      case 'attempts': return <Attempts />;
      case 'audit': return <Audit />;
      case 'posting': return <Posting me={me} />;
      case 'leftover': return <Leftover settings={settings} />;
      case 'daybook': return <Daybook me={me} editable={false} settings={settings} />;
      case 'edits': return <Daybook key="edits" me={me} editable settings={settings} />;
      default: return null;
    }
  };

  const dateLabel = new Intl.DateTimeFormat('ar', { weekday: 'long' }).format(now) + ' ' + today().split('-').reverse().join('/') + ' · ' +
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(now);

  return (
    <div className={'app' + (tab.page === 'sales' && !inv ? ' compact' : '') + (menuOpen ? ' menu-open' : '')}>
      {toast.node}
      <div className="side-backdrop no-print" onClick={() => setMenuOpen(false)} />
      <aside className="side no-print">
        <div className="brand"><Logo /><div><b>ميزان</b><small>{settings?.shop_title || 'كمسيون خضار وفواكه'}</small></div></div>
        <nav className="nav">
          {sections.map((s) => (
            <div key={s.id}>
              {s.id === SEPARATOR_BEFORE && <div className="sep" />}
              <button className={s.id === section.id && !inv ? 'active' : ''} title={s.label} onClick={() => go(s.id)}>
                <Icon name={s.icon} /><span className="lbl">{s.label}</span>
              </button>
            </div>
          ))}
        </nav>
        <div className="user-box">
          <Avatar name={me.display_name} id={me.id} />
          <div style={{ minWidth: 0 }}><b>{me.display_name}</b><span className="role">{ROLE_LABEL[me.role]}</span></div>
          <div className="acts">
            <button className="icon-btn" title="تغيير كلمة السر" onClick={changePw} style={{ width: 30, height: 30 }}><Icon name="key" size={15} /></button>
            <button className="icon-btn" title="خروج" onClick={logout} style={{ width: 30, height: 30 }}><Icon name="logout" size={15} /></button>
          </div>
        </div>
      </aside>

      <div className="content">
        <header className="topbar no-print">
          <button className="icon-btn menu-btn" title="القائمة" aria-label="القائمة" onClick={() => setMenuOpen(true)}><Icon name="menu" /></button>
          {inv ? <div className="crumb">فواتير المزارعين › <b>فاتورة <span className="num">{inv.invoiceNo}</span></b></div> : <h1 className="sec-title">{section.label}</h1>}
          {!inv && section.tabs.length > 1 && (
            <div className="tabs top-tabs">
              {section.tabs.map((t, i) => (
                <button key={t.label} className={t === tab ? 'on' : ''} onClick={() => { setParty(null); setTabIdx(i); }}>
                  {t.label}{t.key && <span className="muted" style={{ fontSize: 10.5, marginInlineStart: 6 }}>{t.key}</span>}
                </button>
              ))}
            </div>
          )}
          <span className="spacer" />
          {getYear() && <button className="year-banner" onClick={() => setYear('')} title="رجوع للسنة الحالية">أرشيف سنة <b className="num">{getYear()}</b> · رجوع للحالية</button>}
          <span className="chip num date-chip">{dateLabel}</span>
          <button className="icon-btn theme-btn" title={'المظهر: ' + THEME_LABEL[theme] + ' (اضغط للتغيير)'} onClick={() => setTheme(THEME_NEXT[theme])}>
            <Icon name={theme === 'light' ? 'sun' : theme === 'dark' ? 'moon' : 'auto'} /><span>{THEME_LABEL[theme] === 'تلقائي حسب ويندوز' ? 'تلقائي' : THEME_LABEL[theme]}</span>
          </button>
          <button className="icon-btn" title="التنبيهات" onClick={() => go('dashboard')}><Icon name="bell" /></button>
        </header>
        <main className="main">
          {inv ? (
            <InvoiceView farmerId={inv.farmerId} invoiceNo={inv.invoiceNo} onBack={() => setInv(null)} />
          ) : (
            <>
              <div className="page" key={section.id + '/' + tab.label}>{page(tab)}</div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
