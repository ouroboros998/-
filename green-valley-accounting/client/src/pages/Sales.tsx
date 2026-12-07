import { useEffect, useMemo, useRef, useState } from 'react';
import { api, jd, qn, today } from '../api';
import { PartyPicker, enterNext, useToast, useParties } from '../components';
import { Icon, Avatar } from '../icons';
import { lineBreakdown } from '../../../shared/src/calc.ts';
import { amountInWords } from '../../../shared/src/words.ts';

type Mode = 'piece' | 'weight' | 'import_piece' | 'import_weight' | 'unload';
const MODES: { id: Mode; label: string; sub: string }[] = [
  { id: 'piece', label: 'عادي', sub: 'العبوة × السعر' },
  { id: 'weight', label: 'وزن', sub: 'الكيلو × السعر' },
  { id: 'import_piece', label: 'مستورد', sub: '+ رسوم المستورد' },
  { id: 'import_weight', label: 'مستورد وزن', sub: '+ رسوم المستورد' },
  { id: 'unload', label: 'تفريغ', sub: 'عدد بلا سعر' },
];
const UNLOAD_BUYER = { id: 9999, name: 'تفريغ', buyer_fee_rate: 0 };

export default function Sales({ onOpenInvoice: _open, canDelete }: { onOpenInvoice: (farmerId: number, invoiceNo: number) => void; canDelete: boolean }) {
  const toast = useToast();
  const [settings, setSettings] = useState<any>(null);
  const [date, setDate] = useState(today());
  const [farmer, setFarmer] = useState<any>(null);
  const [farmerBal, setFarmerBal] = useState<number | null>(null);
  const [shipment, setShipment] = useState('');
  const [ship, setShip] = useState<{ continuing: boolean; last: number | null; manual: boolean } | null>(null);
  const [invoiceNo, setInvoiceNo] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>('piece');

  const [buyer, setBuyer] = useState<any>(null);
  const [buyerBal, setBuyerBal] = useState<number | null>(null);
  const [item, setItem] = useState<any>(null);
  const [qty, setQty] = useState('');
  const [qtyInfo, setQtyInfo] = useState('');
  const [weight, setWeight] = useState('');
  const [price, setPrice] = useState('');
  const [wages, setWages] = useState('');
  const [misc, setMisc] = useState('');
  const [miscCalc, setMiscCalc] = useState<string | null>(null); // وزن البضاعة لحاسبة البلدية

  const [lines, setLines] = useState<any[]>([]);
  const [totals, setTotals] = useState<any>(null);
  const [stock, setStock] = useState<any[]>([]);
  const [intakeQty, setIntakeQty] = useState('');
  const [addMore, setAddMore] = useState(false);
  const [invText, setInvText] = useState('');
  const navRef = useRef<any>(null); // فاتورة قديمة مفتوحة بالتنقل
  const lastItem = useRef<any>(null);
  const [pay, setPay] = useState<{ amount: string } | null>(null);
  const [editCharges, setEditCharges] = useState<{ wages: string; misc: string } | null>(null);

  const [editing, setEditing] = useState<any>(null); // سطر قيد التعديل
  const buyersList = useParties('buyers');
  const rFarmer = useRef<HTMLInputElement>(null);
  const rShip = useRef<HTMLInputElement>(null);
  const rBuyer = useRef<HTMLInputElement>(null);
  const rItem = useRef<HTMLInputElement>(null);
  const rQty = useRef<HTMLInputElement>(null);
  const rQtyInfo = useRef<HTMLInputElement>(null);
  const rWeight = useRef<HTMLInputElement>(null);
  const rPrice = useRef<HTMLInputElement>(null);
  const rWages = useRef<HTMLInputElement>(null);
  const rMisc = useRef<HTMLInputElement>(null);
  const rIntake = useRef<HTMLInputElement>(null);

  const isUnload = mode === 'unload';
  const byWeight = mode === 'weight' || mode === 'import_weight';
  const isImport = mode === 'import_piece' || mode === 'import_weight';
  const effBuyer = isUnload ? UNLOAD_BUYER : buyer;
  // الأجور والمتفرقة مرة واحدة مع أول سطر في الفاتورة
  const chargesLocked = lines.length > 0;

  const [allItems, setAllItems] = useState<any[]>([]);
  useEffect(() => { api('/settings').then(setSettings); api('/items').then(setAllItems); }, []);

  const clearLine = () => { setQty(''); setQtyInfo(''); setWeight(''); setPrice(''); setBuyer(null); setEditing(null); };
  const newInvoice = () => {
    clearLine(); setFarmer(null); setItem(null); setWages(''); setMisc(''); setLines([]); setTotals(null); setStock([]);
    setTimeout(() => rFarmer.current?.focus(), 0);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F3') { e.preventDefault(); newInvoice(); }
      else if (e.key === 'PageUp') { e.preventDefault(); navTo('prev'); }
      else if (e.key === 'PageDown') { e.preventDefault(); navTo('next'); }
      else if (e.key === 'Escape' && editing) { e.preventDefault(); clearLine(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => { setTimeout(() => rFarmer.current?.focus(), 0); }, []);

  // المزارع → رصيده + الشحنة التلقائية
  useEffect(() => {
    setFarmerBal(null);
    if (!farmer) { setShipment(''); setShip(null); return; }
    api(`/balance/farmer/${farmer.id}`).then((r: any) => setFarmerBal(r.balance)).catch(() => {});
    const nav = navRef.current;
    if (nav && nav.farmer_id === farmer.id) {
      navRef.current = null;
      setShipment(String(nav.shipment_no));
      setShip({ continuing: true, last: nav.shipment_no, manual: false });
      return;
    }
    api(`/shipments/next?farmer_id=${farmer.id}&date=${date}`).then((r: any) => {
      setShipment(String(r.shipment_no));
      setShip({ continuing: r.continuing, last: r.last ?? (r.continuing ? r.shipment_no : null), manual: false });
    });
  }, [farmer, date]);

  useEffect(() => { setInvText(invoiceNo ? String(invoiceNo) : ''); }, [invoiceNo]);
  useEffect(() => {
    if (!farmer || !shipment) { setInvoiceNo(null); return; }
    api(`/invoices/resolve?farmer_id=${farmer.id}&shipment_no=${shipment}`).then((r: any) => setInvoiceNo(r.invoice_no));
  }, [farmer, shipment]);

  const loadStock = () => {
    if (farmer && shipment) api(`/stock?farmer_id=${farmer.id}&shipment_no=${shipment}&date=${date}`).then(setStock);
    else setStock([]);
  };
  const refresh = () => {
    loadStock();
    if (!farmer || !invoiceNo) { setLines([]); setTotals(null); return; }
    api(`/reports/invoice/${farmer.id}/${invoiceNo}`).then((r: any) => { setLines(r.lines); setTotals(r.totals); });
  };
  useEffect(refresh, [farmer, invoiceNo, shipment, date]);

  useEffect(() => {
    setBuyerBal(null);
    if (buyer && !isUnload) api(`/balance/buyer/${buyer.id}`).then((r: any) => setBuyerBal(r.balance)).catch(() => {});
  }, [buyer, isUnload]);

  const remainingFor = (name?: string) => stock.find((s) => s.item_name === name)?.remaining as number | undefined;

  const preview = useMemo(() => {
    if (!farmer || !effBuyer || !settings || isUnload) return null;
    return lineBreakdown({
      qty: byWeight ? 0 : Number(qty) || 0,
      qty_info: byWeight ? Number(qtyInfo) || 0 : 0,
      weight: byWeight ? Number(weight) || 0 : 0,
      price: Number(price) || 0,
      commission_rate: farmer.commission_rate, seller_fee_rate: farmer.seller_fee_rate,
      buyer_fee_rate: effBuyer.buyer_fee_rate, tax_rate: settings.tax_rate,
      porterage: farmer.porterage, porterage_rate: settings.porterage_rate,
      import_fee_rate: isImport ? settings.import_fee_rate : 0, wages: 0, wages2: 0,
    });
  }, [farmer, effBuyer, settings, qty, qtyInfo, weight, price, byWeight, isImport, isUnload]);

  const save = async () => {
    if (!farmer) return toast.err('اختر المزارع');
    if (!shipment) return toast.err('رقم الشحنة مطلوب');
    if (!effBuyer) return toast.err('اختر المشتري');
    if (!item) return toast.err('اختر الصنف');
    if (isUnload ? !Number(qty) : !Number(price)) return toast.err(isUnload ? 'أدخل عدد الصناديق المفرّغة' : 'أدخل السعر');
    if (!isUnload && (byWeight ? !Number(weight) : !Number(qty))) return toast.err(byWeight ? 'أدخل الوزن' : 'أدخل العدد');
    const boxes = byWeight ? Number(qtyInfo) || 0 : Number(qty) || 0;
    const own = editing && editing.item_name === item.name ? Number(editing.unloaded || editing.qty || editing.qty_info) || 0 : 0;
    const rem0 = remainingFor(item.name);
    const rem = rem0 === undefined ? undefined : rem0 + own;
    if (rem !== undefined && boxes > rem && !confirm(`الباقي من ${item.name} في هذه الشحنة ${rem} عبوة فقط. هل تريد الحفظ؟`)) return;
    if (editing) {
      try {
        await api('/sales/' + editing.id, {
          method: 'PUT',
          body: isUnload
            ? { buyer_id: UNLOAD_BUYER.id, item_id: item.id ?? null, item_name: item.name, unloaded: Number(qty), qty: 0, qty_info: 0, weight: 0, price: 0 }
            : { buyer_id: effBuyer.id, item_id: item.id ?? null, item_name: item.name, qty: byWeight ? 0 : Number(qty), qty_info: byWeight ? Number(qtyInfo) || 0 : 0, weight: byWeight ? Number(weight) : 0, price: Number(price), unloaded: 0 },
        });
        toast.ok('عُدّل السطر وسُجّل التعديل باسمك');
        clearLine(); refresh();
        setTimeout(() => rBuyer.current?.focus(), 0);
      } catch (e: any) { toast.err(e.message); }
      return;
    }
    const charges = chargesLocked ? {} : { wages: Number(wages) || 0, wages2: Number(misc) || 0 };
    try {
      await api('/sales', {
        method: 'POST',
        body: isUnload
          ? { invoice_no: invoiceNo, farmer_id: farmer.id, shipment_no: Number(shipment), buyer_id: UNLOAD_BUYER.id, item_id: item.id, item_name: item.name, mode: 'piece', unloaded: Number(qty), date, ...charges }
          : {
            invoice_no: invoiceNo, farmer_id: farmer.id, shipment_no: Number(shipment), buyer_id: effBuyer.id, item_id: item.id, item_name: item.name, mode,
            qty: byWeight ? 0 : Number(qty), qty_info: byWeight ? Number(qtyInfo) || 0 : 0, weight: byWeight ? Number(weight) : 0, price: Number(price), date, ...charges,
          },
      });
      setQty(''); setQtyInfo(''); setWeight(''); setPrice('');
      if (!chargesLocked) { setWages(''); setMisc(''); }
      if (!isUnload) setBuyer(null);
      refresh();
      setTimeout(() => (isUnload ? rQty : rBuyer).current?.focus(), 0);
    } catch (e: any) { toast.err(e.message); }
  };

  const del = async (id: number) => {
    if (!confirm('حذف هذا السطر؟ يُسجَّل الحذف باسمك.')) return;
    try { await api('/sales/' + id, { method: 'DELETE' }); refresh(); } catch (e: any) { toast.err(e.message); }
  };

  const startEdit = (l: any) => {
    const unl = l.buyer_id === UNLOAD_BUYER.id;
    const w = !unl && Number(l.weight) > 0;
    setMode(unl ? 'unload' : (l.import_fee_rate ? (w ? 'import_weight' : 'import_piece') : (w ? 'weight' : 'piece')));
    setBuyer(unl ? null : (buyersList.find((b) => b.id === l.buyer_id) ?? { id: l.buyer_id, name: l.buyer_name, buyer_fee_rate: l.buyer_fee_rate }));
    setItem(allItems.find((x) => x.name === l.item_name) ?? { id: l.item_id, name: l.item_name });
    setQty(String(unl ? l.unloaded : (w ? '' : l.qty)));
    setQtyInfo(w ? String(l.qty_info || '') : '');
    setWeight(w ? String(l.weight) : '');
    setPrice(unl ? '' : String(l.price));
    setEditing(l);
    setTimeout(() => (unl ? rQty : rBuyer).current?.focus(), 0);
  };

  // التثبيت من سطر الإدخال: العدد الكامل للصنف اللي نزل من الشاحنة
  const addIntake = async () => {
    const n = Number(intakeQty);
    if (!n) { (byWeight ? rQtyInfo : rQty).current?.focus(); return; } // فاضي: تخطّي
    if (!farmer || !shipment || !item) return toast.err('اختر المزارع والصنف أولاً');
    try {
      const sh: any = await api('/shipments', { method: 'POST', body: { farmer_id: farmer.id, shipment_no: Number(shipment), date } });
      await api('/intake', { method: 'POST', body: { shipment_id: sh.id, item_id: item.id ?? null, item_name: item.name, qty: n, date } });
      toast.ok(`ثُبّت ${n} عبوة ${item.name}${addMore ? ' (زيادة)' : ''}`);
      setIntakeQty(''); setAddMore(false); loadStock();
      setTimeout(() => (byWeight ? rQtyInfo : rQty).current?.focus(), 0);
    } catch (e: any) { toast.err(e.message); }
  };
  const isRegistered = (name?: string) => !!stock.find((x) => x.item_name === name && (x.intake > 0 || x.carried > 0));
  const afterItem = () => {
    const it = lastItem.current ?? item;
    if (!isUnload && it && !isRegistered(it.name)) rIntake.current?.focus();
    else (byWeight ? rQtyInfo : rQty).current?.focus();
  };

  // التنقل بين الفواتير
  const navTo = async (dir: 'prev' | 'next' | 'exact', no?: number) => {
    try {
      const r: any = await api(`/invoices/nav?dir=${dir}&invoice_no=${no ?? invoiceNo ?? 0}&date=${today()}`);
      clearLine(); setWages(''); setMisc(''); setItem(null);
      navRef.current = r;
      setDate(r.date);
      setFarmer(r.farmer);
      setTimeout(() => rBuyer.current?.focus(), 0);
    } catch (e: any) { toast.err(e.message); setInvText(invoiceNo ? String(invoiceNo) : ''); }
  };

  const quickPay = async () => {
    if (!buyer || !Number(pay?.amount)) return toast.err('اكتب المبلغ');
    try {
      await api('/payments', { method: 'POST', body: { buyer_id: buyer.id, amount: Number(pay!.amount), date } });
      toast.ok(`قُبض ${jd(Number(pay!.amount))} من ${buyer.name}`);
      setPay(null);
      api(`/balance/buyer/${buyer.id}`).then((r: any) => setBuyerBal(r.balance));
    } catch (e: any) { toast.err(e.message); }
  };

  const saveCharges = async () => {
    if (!farmer || !invoiceNo || !editCharges) return;
    try {
      await api(`/invoices/${farmer.id}/${invoiceNo}/charges`, { method: 'PUT', body: { wages: Number(editCharges.wages) || 0, wages2: Number(editCharges.misc) || 0 } });
      setEditCharges(null); refresh(); toast.ok('عُدّلت الأجور والمتفرقة وسُجّل التعديل باسمك');
    } catch (e: any) { toast.err(e.message); }
  };

  const applyMiscCalc = () => {
    const rate = Number(item?.municipal_rate) || 0;
    if (!rate) return toast.err('حدّد نسبة البلدية لهذا الصنف من الإعدادات أولاً');
    setMisc(String(Math.round(Number(miscCalc) * rate * 1000) / 1000));
    setMiscCalc(null);
  };

  const t = totals;
  const pct = (r: number) => `${Math.round((r ?? 0) * 1000) / 10}%`;
  const firstFocus = () => (isUnload ? rItem : rBuyer).current?.focus();

  const remain = item ? remainingFor(item.name) : undefined;
  const canEditLine = true;

  return (
    <div className="entry">
      {toast.node}

      {/* بطاقة الإدخال: كل شيء بسطر واحد */}
      <div className={'card ent' + (editing ? ' editing' : '')}>
        <div className="ent-top">
          {MODES.map((m) => (
            <button key={m.id} className={'m' + (mode === m.id ? ' on' : '') + (m.id === 'unload' ? ' un' : '')} title={m.sub}
              onClick={() => { setMode(m.id); setTimeout(firstFocus, 0); }}>
              {m.label}{m.id.startsWith('import') && settings ? <small className="num"> +{pct(settings.import_fee_rate)}</small> : null}
            </button>
          ))}
          {editing && <span className="badge warn" style={{ marginInlineStart: 8 }}>تعديل سطر · Esc للإلغاء</span>}
          <div className="inv">
            <span>التاريخ</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="date-in" />
            <span>فاتورة</span>
            <div className="inv-nav">
              <button title="الفاتورة السابقة (PageUp)" onClick={() => navTo('prev')}>→</button>
              <input className="no num" value={invText} placeholder="—" title="اكتب رقم الفاتورة واضغط Enter"
                onChange={(e) => setInvText(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter' && invText) navTo('exact', Number(invText)); }} />
              <button title="الفاتورة التالية (PageDown)" onClick={() => navTo('next')}>←</button>
            </div>
          </div>
        </div>

        <div className={'F' + (chargesLocked ? ' locked' : '')} style={{ ['--nf' as any]: (byWeight ? 1 : 0) + (isUnload ? 0 : 2) + 3 }}>
          <div className="fld f-farmer">
            <label>المزارع</label>
            <PartyPicker kind="farmers" value={farmer} onChange={(p) => { setFarmer(p); setEditing(null); }} inputRef={rFarmer} placeholder="الرقم أو الاسم" onEnter={firstFocus} />
            <div className="hint">{farmer ? <>كمسيون <b className="num">{pct(farmer.commission_rate)}</b> · عتالة <b className="num">{farmer.porterage}</b>{farmerBal !== null && <> · رصيده <b className="num" style={{ color: farmerBal >= 0 ? 'var(--good)' : 'var(--danger)' }}>{jd(farmerBal)}</b></>}</> : 'F3 فاتورة جديدة'}</div>
          </div>
          <div className="fld f-ship">
            <label>الشحنة {ship && <span className={'badge ' + (ship.manual ? 'warn' : 'acc')} style={{ fontSize: 10, padding: '0 7px' }}>{ship.manual ? 'يدوي' : 'تلقائي'}</span>}</label>
            <input ref={rShip} className="num ship-in" value={shipment} disabled={!farmer}
              onChange={(e) => { setShipment(e.target.value.replace(/\D/g, '')); setShip((x) => (x ? { ...x, manual: true } : x)); }}
              onKeyDown={(e) => enterNext(e, rBuyer)} />
            <div className="hint">{ship?.manual ? 'بيات على شحنة سابقة' : ship?.last ? <>آخر شحنة <b className="num">{ship.last}</b></> : ' '}</div>
          </div>
          <div className="fld f-buyer">
            <label>المشتري</label>
            {isUnload ? <div className="fake-in">9999 · تفريغ</div>
              : <PartyPicker kind="buyers" value={buyer} onChange={setBuyer} inputRef={rBuyer} placeholder="الرقم أو الاسم" onEnter={() => rItem.current?.focus()} />}
            <div className="hint">{isUnload ? 'تالف / لم يُبع / أخذه المزارع' : buyerBal !== null ? <>مديونيته <b className="num">{jd(buyerBal)}</b> · <button className="link" style={{ fontSize: 11.5 }} onClick={() => setPay({ amount: '' })}>قبض سريع</button></> : ' '}</div>
          </div>
          <div className="fld f-item">
            <label>الصنف</label>
            <PartyPicker kind="items" value={item} onChange={(p) => { setItem(p); lastItem.current = p; setIntakeQty(''); setAddMore(false); }} inputRef={rItem} placeholder="الصنف" onEnter={afterItem} />
            <div className="hint">{item && remain === undefined ? 'لم يُبع منه على الشحنة' : ' '}</div>
          </div>
          {!isUnload && (() => {
            const st = item ? stock.find((x) => x.item_name === item.name) : undefined;
            const reg = item && isRegistered(item.name);
            return (
              <div className="fld f-n f-intake">
                <label>التثبيت</label>
                {reg && !addMore
                  ? <div className="fake-in lock" title="مثبّت على هذه الشحنة"><Icon name="lock" size={12} /> <span className="num">{st?.intake}</span></div>
                  : <input ref={rIntake} className="num intake-in" inputMode="numeric" value={intakeQty} disabled={!item}
                      placeholder={addMore ? '+ زيادة' : 'العدد الكامل'} onChange={(e) => setIntakeQty(e.target.value.replace(/\D/g, ''))}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addIntake(); } else if (e.key === 'Escape') setAddMore(false); }} />}
                <div className="hint">
                  {reg ? <>{st?.carried ? <>بيات <b className="num">{st.carried}</b> · </> : null}باقٍ <b className="num">{st?.remaining}</b>
                    {!addMore && <> · <button className="link" style={{ fontSize: 11.5 }} onClick={() => { setAddMore(true); setTimeout(() => rIntake.current?.focus(), 0); }}>زيادة</button></>}</>
                    : item ? <span style={{ color: 'var(--warn)' }}>صنف جديد على الشحنة</span> : ' '}
                </div>
              </div>
            );
          })()}
          {byWeight && (
            <div className="fld f-n">
              <label>العبوات</label>
              <input ref={rQtyInfo} className="num" inputMode="decimal" value={qtyInfo} onChange={(e) => setQtyInfo(e.target.value)} onKeyDown={(e) => enterNext(e, rWeight)} />
              <div className="hint">للعتالة</div>
            </div>
          )}
          <div className="fld f-n">
            <label>{isUnload ? 'الصناديق' : byWeight ? 'الوزن' : 'العدد'}</label>
            {byWeight
              ? <input ref={rWeight} className="num" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} onKeyDown={(e) => enterNext(e, rPrice)} />
              : <input ref={rQty} className="num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => enterNext(e, isUnload ? undefined : rPrice, save)} />}
            <div className="hint">{byWeight ? 'كغم' : 'عبوة'}</div>
          </div>
          {!isUnload && (
            <div className="fld f-n">
              <label>السعر</label>
              <input ref={rPrice} className="num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)}
                onKeyDown={(e) => enterNext(e, chargesLocked || editing ? undefined : rWages, save)} />
              <div className="hint">{byWeight ? 'دينار/كغم' : 'دينار/عبوة'}</div>
            </div>
          )}
          <div className="fld f-n">
            <label>أجور</label>
            {chargesLocked || editing
              ? <div className="fake-in lock"><Icon name="lock" size={12} /> <span className="num">{jd(t?.wages)}</span></div>
              : <input ref={rWages} className="num" inputMode="decimal" value={wages} onChange={(e) => setWages(e.target.value)} onKeyDown={(e) => enterNext(e, rMisc)} placeholder="0" />}
            <div className="hint">{chargesLocked ? 'من الملخص' : 'مع أول سطر'}</div>
          </div>
          <div className="fld f-n">
            <label>متفرقة</label>
            {chargesLocked || editing
              ? <div className="fake-in lock"><Icon name="lock" size={12} /> <span className="num">{jd(t?.wages2)}</span></div>
              : <input ref={rMisc} className="num" inputMode="decimal" value={misc} onChange={(e) => setMisc(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} placeholder="0" />}
            <div className="hint">{chargesLocked ? 'رسوم البلدية' : <button className="link" style={{ fontSize: 11.5 }} onClick={() => setMiscCalc('')}>احسب من الوزن</button>}</div>
          </div>
          <div className="fld f-save">
            <label>&nbsp;</label>
            <button className="btn primary save-btn" onClick={save}>{editing ? 'حفظ التعديل ↵' : 'حفظ ↵'}</button>
            <div className="hint">{editing ? <button className="link" style={{ fontSize: 11.5 }} onClick={clearLine}>إلغاء</button> : ' '}</div>
          </div>
        </div>

        {miscCalc !== null && (
          <div className="inline-box">
            <b>حاسبة رسوم البلدية</b>
            <span>وزن البضاعة على ميزان السوق (كغم)</span>
            <input autoFocus className="num" style={{ width: 120 }} value={miscCalc} onChange={(e) => setMiscCalc(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applyMiscCalc()} />
            <span className="muted">× نسبة {item?.name ?? 'الصنف'} <b className="num">{item?.municipal_rate ?? 0}</b></span>
            <button className="btn sm primary" onClick={applyMiscCalc}>تعبئة</button>
            <button className="btn sm" onClick={() => setMiscCalc(null)}>إلغاء</button>
          </div>
        )}
        {pay && buyer && (
          <div className="inline-box">
            <b>قبض سريع من {buyer.name}</b>
            <input autoFocus className="num" style={{ width: 140 }} placeholder="المبلغ" value={pay.amount} onChange={(e) => setPay({ amount: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && quickPay()} />
            <button className="btn sm primary" onClick={quickPay}>حفظ الدفعة</button>
            <button className="btn sm" onClick={() => setPay(null)}>إلغاء</button>
          </div>
        )}

        <div className="kbd">
          <span><kbd>Enter</kbd> الخانة التالية</span>
          <span><kbd>Enter</kbd> على السعر = حفظ</span>
          <span><kbd>F3</kbd> فاتورة جديدة</span>
          {editing && <span><kbd>Esc</kbd> إلغاء التعديل</span>}
          {stock.length > 0 && (
            <div className="ch">أصناف الشحنة:
              {stock.map((x) => (
                <button key={x.item_name} className={'ichip' + (item?.name === x.item_name ? ' on' : '')}
                  onClick={() => { setItem(allItems.find((y) => y.name === x.item_name) ?? { id: null, name: x.item_name }); setTimeout(() => (byWeight ? rQtyInfo : rQty).current?.focus(), 0); }}>
                  {x.item_name} · <b className="num">{x.remaining}</b>
                </button>
              ))}
            </div>
          )}
        </div>

        {preview ? (
          <div className="calc">
            <div>الخام<b className="num">{jd(preview.gross)}</b></div>
            <div><span>العمولة <span className="num">{pct(farmer.commission_rate)}</span></span><b className="num">{jd(preview.commission)}</b></div>
            {preview.sellerFee > 0 && <div>البلدية<b className="num">{jd(preview.sellerFee)}</b></div>}
            {preview.taxAmount > 0 && <div>الضريبة<b className="num">{jd(preview.taxAmount)}</b></div>}
            <div>العتالة<b className="num">{jd(preview.porterage)}</b></div>
            <div className="net">صافي المزارع<b className="num">{jd(preview.netToFarmer)}</b></div>
            <div>على المشتري<b className="num">{jd(preview.buyerPrice)}</b></div>
          </div>
        ) : isUnload ? <div className="calc"><div style={{ color: 'var(--warn)' }}>التفريغ يخصم الصناديق من بضاعة الشحنة بلا سعر ولا أي أثر مالي.</div></div> : null}
      </div>

      <div className="grid3">
        {/* سطور الفاتورة */}
        <div className="card pane">
          <div className="sec-t"><h2>سطور الفاتورة</h2>{lines.length > 0 && <span className="badge acc num">{lines.length}</span>}</div>
          <div className="scroll">
            <table>
              <thead><tr><th style={{ width: 4, padding: 0 }}></th><th>المشتري</th><th>الصنف</th><th className="n">العدد</th><th className="n">الوزن</th><th className="n">السعر</th><th className="n">المبلغ</th><th></th></tr></thead>
              <tbody>
                {lines.length === 0 && <tr><td colSpan={8} className="empty">{farmer ? 'لا توجد سطور بعد' : 'اكتب رقم المزارع، ورقم الشحنة يُعبّأ تلقائياً'}</td></tr>}
                {lines.map((l) => (
                  <tr key={l.id} className={editing?.id === l.id ? 'row-edit' : ''}>
                    <td className={'stripe ' + (l.unloaded && !l.price ? 'gr' : l.import_fee_rate ? 'a' : '')}><i /></td>
                    <td><div className="person"><Avatar name={l.buyer_name ?? ''} id={l.buyer_id} sm /><span><span className="muted num">{l.buyer_id}</span> {l.buyer_name}</span></div></td>
                    <td>{l.item_name} {l.import_fee_rate ? <span className="badge warn">مستورد</span> : null}</td>
                    <td className="n">{l.unloaded ? <span className="badge">تفريغ {qn(l.unloaded)}</span> : qn(l.qty || l.qty_info)}</td>
                    <td className="n">{qn(l.weight)}</td>
                    <td className="n">{l.price ? jd(l.price) : ''}</td>
                    <td className="n" style={{ fontWeight: 700 }}>{l.gross ? jd(l.gross) : ''}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {canEditLine && <button className="btn sm" onClick={() => startEdit(l)}>تعديل</button>}{' '}
                      {canDelete && <button className="btn sm danger" onClick={() => del(l.id)}>حذف</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
              {lines.length > 0 && t && (
                <tfoot><tr><td></td><td colSpan={2}>المجموع</td><td className="n">{qn(t.boxes)}</td><td></td><td></td><td className="n">{jd(t.gross)}</td><td></td></tr></tfoot>
              )}
            </table>
          </div>
        </div>

        {/* تثبيت بضاعة الشحنة */}
        <div className="card pane">
          <div className="sec-t"><span className="step teal">✓</span><h2>تثبيت بضاعة الشحنة {shipment && <span className="num">{shipment}</span>}</h2></div>
          <div className="scroll">
            <table className="stk">
              <thead><tr><th>الصنف</th><th className="n">المثبّت</th><th className="n">المباع</th><th className="n">الباقي</th></tr></thead>
              <tbody>
                {stock.length === 0 && <tr><td colSpan={4} className="empty">سجّل العدد الكامل لكل صنف دخل مع الشاحنة</td></tr>}
                {stock.map((x) => (
                  <tr key={x.item_name}>
                    <td><b>{x.item_name}</b> {x.carried > 0 && <span className="badge warn" style={{ fontSize: 10.5 }}>بيات {x.carried}</span>}
                      <div className="meter"><i style={{ width: (x.intake ? Math.min(100, (x.sold / x.intake) * 100) : 100) + '%', background: x.remaining < 0 ? 'var(--danger)' : undefined }} /></div></td>
                    <td className="n">{x.intake}</td><td className="n">{x.sold}</td>
                    <td className="n" style={{ fontWeight: 700, color: x.remaining < 0 ? 'var(--danger)' : x.remaining === 0 ? 'var(--muted)' : 'var(--warn)' }}>{x.remaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* ملخص الفاتورة */}
        <div className="card pane">
          <div className="sec-t"><h2>ملخص الفاتورة {invoiceNo && <span className="num">{invoiceNo}</span>}</h2></div>
          <div className="rec">
            <div className="l">المجموع الخام <b className="num">{jd(t?.gross)}</b></div>
            <div className="l"><span>العمولة {farmer && <span className="num">{pct(farmer.commission_rate)}</span>}</span><b className="num">− {jd(t?.commission)}</b></div>
            {t?.sellerFee > 0 && <div className="l">رسوم البلدية (نسبة) <b className="num">− {jd(t.sellerFee)}</b></div>}
            {t?.taxAmount > 0 && <div className="l">الضريبة <b className="num">− {jd(t.taxAmount)}</b></div>}
            <div className="l"><span>العتالة · <span className="num">{qn(t?.boxes) || 0}</span> عبوة</span><b className="num">− {jd(t?.porterage)}</b></div>
            {editCharges ? (
              <div className="l" style={{ gap: 6 }}>
                <input className="num" style={{ width: 80, minHeight: 32 }} value={editCharges.wages} onChange={(e) => setEditCharges({ ...editCharges, wages: e.target.value })} placeholder="أجور" />
                <input className="num" style={{ width: 80, minHeight: 32 }} value={editCharges.misc} onChange={(e) => setEditCharges({ ...editCharges, misc: e.target.value })} placeholder="متفرقة" />
                <button className="btn sm primary" onClick={saveCharges}>حفظ</button><button className="btn sm" onClick={() => setEditCharges(null)}>×</button>
              </div>
            ) : (
              <>
                <div className="l"><span>الأجور {chargesLocked && <Icon name="lock" size={12} />}</span><b className="num">− {jd(t?.wages)}</b></div>
                <div className="l"><span>متفرقة (البلدية) {chargesLocked && <Icon name="lock" size={12} />}</span><b className="num">− {jd(t?.wages2)}</b></div>
              </>
            )}
            {t?.importFee > 0 && <div className="l">رسوم المستورد <b className="num">+ {jd(t.importFee)}</b></div>}
            {chargesLocked && canDelete && !editCharges && (
              <button className="link" style={{ fontSize: 12, marginTop: 6, marginInlineStart: 0 }} onClick={() => setEditCharges({ wages: String(t?.wages ?? 0), misc: String(t?.wages2 ?? 0) })}>تعديل الأجور والمتفرقة</button>
            )}
            <div className="tot"><span>الصافي للمزارع</span><b className="num">{jd(t?.netToFarmer)}</b></div>
            {t && t.netToFarmer > 0 && <div className="words">{amountInWords(t.netToFarmer)}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
