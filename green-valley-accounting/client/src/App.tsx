import { useEffect, useState } from 'react';
import Sales from './pages/Sales';
import Intake from './pages/Intake';
import { Receipts, Payouts } from './pages/Cash';
import { Statement, Collection, Entitlements, Results, Invoices, InvoiceView } from './pages/Reports';
import { Dashboard, Parties, Settings } from './pages/Admin';

type Page =
  | 'home' | 'sales' | 'intake' | 'receipts' | 'payouts'
  | 'buyerStmt' | 'farmerStmt' | 'collection' | 'entitlements' | 'invoices' | 'results'
  | 'farmers' | 'buyers' | 'settings' | 'invoice';

const NAV: { group: string; items: { id: Page; label: string; key?: string }[] }[] = [
  { group: 'العمل اليومي', items: [
    { id: 'home', label: 'اليوم' },
    { id: 'sales', label: 'شاشة البيع', key: 'F2' },
    { id: 'intake', label: 'تثبيت البضاعة', key: 'F3' },
    { id: 'receipts', label: 'القبض من المشترين', key: 'F4' },
    { id: 'payouts', label: 'تسديد المزارعين', key: 'F6' },
  ] },
  { group: 'الكشوف والتقارير', items: [
    { id: 'buyerStmt', label: 'كشف حساب مشتري', key: 'F7' },
    { id: 'farmerStmt', label: 'كشف حساب مزارع', key: 'F8' },
    { id: 'collection', label: 'كشف التحصيل' },
    { id: 'entitlements', label: 'استحقاقات المزارعين' },
    { id: 'invoices', label: 'فواتير المزارعين' },
    { id: 'results', label: 'النتائج' },
  ] },
  { group: 'البيانات', items: [
    { id: 'farmers', label: 'المزارعون' },
    { id: 'buyers', label: 'المشترون' },
    { id: 'settings', label: 'الإعدادات' },
  ] },
];

export default function App() {
  const [page, setPage] = useState<Page>('home');
  const [party, setParty] = useState<any>(null);
  const [inv, setInv] = useState<{ farmerId: number; invoiceNo: number; back: Page } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const hit = NAV.flatMap((g) => g.items).find((i) => i.key === e.key);
      if (hit) { e.preventDefault(); setParty(null); setPage(hit.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (p: Page) => { setParty(null); setPage(p); };
  const openInvoice = (farmerId: number, invoiceNo: number) => { setInv({ farmerId, invoiceNo, back: page }); setPage('invoice'); };

  return (
    <div className="app">
      <aside className="side">
        <div className="brand"><div className="logo">و</div><div><b>الوادي الأخضر</b><small>كمسيون خضار وفواكه</small></div></div>
        <nav className="nav">
          {NAV.map((g) => (
            <div key={g.group}>
              <div className="nav-group">{g.group}</div>
              {g.items.map((i) => (
                <button key={i.id} className={page === i.id ? 'active' : ''} onClick={() => go(i.id)}>
                  {i.label}{i.key && <kbd>{i.key}</kbd>}
                </button>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <main className="main">
        {page === 'home' && <Dashboard go={(p) => go(p as Page)} />}
        {page === 'sales' && <Sales onOpenInvoice={openInvoice} />}
        {page === 'intake' && <Intake />}
        {page === 'receipts' && <Receipts />}
        {page === 'payouts' && <Payouts />}
        {page === 'buyerStmt' && <Statement kind="buyer" initial={party} />}
        {page === 'farmerStmt' && <Statement kind="farmer" initial={party} />}
        {page === 'collection' && <Collection onOpen={(b) => { setParty(b); setPage('buyerStmt'); }} />}
        {page === 'entitlements' && <Entitlements onOpen={(f) => { setParty(f); setPage('farmerStmt'); }} />}
        {page === 'invoices' && <Invoices onOpen={openInvoice} />}
        {page === 'results' && <Results />}
        {page === 'farmers' && <Parties kind="farmers" />}
        {page === 'buyers' && <Parties kind="buyers" />}
        {page === 'settings' && <Settings />}
        {page === 'invoice' && inv && <InvoiceView farmerId={inv.farmerId} invoiceNo={inv.invoiceNo} onBack={() => setPage(inv.back)} />}
      </main>
    </div>
  );
}
