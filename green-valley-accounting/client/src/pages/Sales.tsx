import { useEffect, useMemo, useRef, useState } from 'react';
import { api, jd, qn, today } from '../api';
import { PartyPicker, enterNext, useToast } from '../components';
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
  const [inItem, setInItem] = useState<any>(null);
  const [inQty, setInQty] = useState('');
  const [pay, setPay] = useState<{ amount: string } | null>(null);
  const [editCharges, setEditCharges] = useState<{ wages: string; misc: string } | null>(null);

  const rShip = useRef<HTMLInputElement>(null);
  const rBuyer = useRef<HTMLInputElement>(null);
  const rItem = useRef<HTMLInputElement>(null);
  const rQty = useRef<HTMLInputElement>(null);
  const rQtyInfo = useRef<HTMLInputElement>(null);
  const rWeight = useRef<HTMLInputElement>(null);
  const rPrice = useRef<HTMLInputElement>(null);
  const rWages = useRef<HTMLInputElement>(null);
  const rMisc = useRef<HTMLInputElement>(null);
  const rInQty = useRef<HTMLInputElement>(null);

  const isUnload = mode === 'unload';
  const byWeight = mode === 'weight' || mode === 'import_weight';
  const isImport = mode === 'import_piece' || mode === 'import_weight';
  const effBuyer = isUnload ? UNLOAD_BUYER : buyer;
  // الأجور والمتفرقة مرة واحدة مع أول سطر في الفاتورة
  const chargesLocked = lines.length > 0;

  const [allItems, setAllItems] = useState<any[]>([]);
  useEffect(() => { api('/settings').then(setSettings); api('/items').then(setAllItems); }, []);

  // المزارع → رصيده + الشحنة التلقائية
  useEffect(() => {
    setFarmerBal(null);
    if (!farmer) { setShipment(''); setShip(null); return; }
    api(`/balance/farmer/${farmer.id}`).then((r: any) => setFarmerBal(r.balance)).catch(() => {});
    api(`/shipments/next?farmer_id=${farmer.id}&date=${date}`).then((r: any) => {
      setShipment(String(r.shipment_no));
      setShip({ continuing: r.continuing, last: r.last ?? (r.continuing ? r.shipment_no : null), manual: false });
    });
  }, [farmer, date]);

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
    const rem = remainingFor(item.name);
    if (rem !== undefined && boxes > rem && !confirm(`الباقي من ${item.name} في هذه الشحنة ${rem} عبوة فقط. هل تريد الحفظ؟`)) return;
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

  const addIntake = async () => {
    if (!farmer || !shipment) return toast.err('اختر المزارع أولاً');
    if (!inItem || !Number(inQty)) return toast.err('اختر الصنف واكتب العدد الكامل');
    try {
      const sh: any = await api('/shipments', { method: 'POST', body: { farmer_id: farmer.id, shipment_no: Number(shipment), date } });
      await api('/intake', { method: 'POST', body: { shipment_id: sh.id, item_id: inItem.id, item_name: inItem.name, qty: Number(inQty), date } });
      toast.ok(`ثُبّت ${inQty} عبوة ${inItem.name}`);
      if (!item) setItem(inItem);
      setInItem(null); setInQty(''); loadStock();
    } catch (e: any) { toast.err(e.message); }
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

  return (
    <div className="entry">
      {toast.node}

      {/* شريط الفاتورة */}
      <div className="card inv-head">
        <div className="cell grow">
          <div className="cap">المزارع <span className="muted" style={{ fontWeight: 400 }}>· بالاسم أو الرقم</span></div>
          {!farmer ? (
            <PartyPicker kind="farmers" value={farmer} onChange={setFarmer} placeholder="ابحث عن المزارع…" autoFocus onEnter={firstFocus} />
          ) : (
            <div className="who">
              <Avatar name={farmer.name} id={farmer.id} />
              <div style={{ minWidth: 0 }}>
                <div className="big">{farmer.name} <span className="muted num" style={{ fontSize: 14, fontWeight: 500 }}>{farmer.id}</span>
                  <button className="link" style={{ fontSize: 12, marginInlineStart: 10 }} onClick={() => { setFarmer(null); setLines([]); setStock([]); }}>تغيير</button></div>
                <div className="meta">كمسيون <b className="num">{pct(farmer.commission_rate)}</b>
                  {farmer.seller_fee_rate ? <> · بلدية <b className="num">{pct(farmer.seller_fee_rate)}</b></> : null}
                  {' '}· عتالة <b className="num">{farmer.porterage}</b>
                  {farmerBal !== null && <> · رصيده <b className="num" style={{ color: farmerBal >= 0 ? 'var(--good)' : 'var(--danger)' }}>{jd(farmerBal)}</b></>}</div>
              </div>
            </div>
          )}
        </div>
        <div className="cell">
          <div className="cap">الشحنة {ship && <span className={'badge ' + (ship.manual ? 'warn' : 'acc')} style={{ fontSize: 10.5 }}>{ship.manual ? 'يدوي' : 'تلقائي'}</span>}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <input ref={rShip} className="ship-in num" value={shipment} disabled={!farmer}
              onChange={(e) => { setShipment(e.target.value.replace(/\D/g, '')); setShip((s) => (s ? { ...s, manual: true } : s)); }}
              onKeyDown={(e) => enterNext(e, rBuyer)} />
            <div className="meta">
              {!ship ? '—' : ship.manual ? 'بضاعة بائتة على شحنة سابقة' : ship.continuing ? 'شحنة اليوم' : 'شحنة جديدة'}
              {ship?.last ? <div>آخر شحنة: <b className="num">{ship.last}</b></div> : null}
              {stock.some((s) => s.carried > 0) && <div style={{ color: 'var(--warn)' }}>فيها بيات من أيام سابقة</div>}
            </div>
          </div>
        </div>
        <div className="cell">
          <div className="cap">التاريخ</div>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="date-in" />
        </div>
        <div className="cell invno">
          <div className="cap">رقم الفاتورة</div>
          <b className="num">{invoiceNo ?? '—'}</b>
        </div>
      </div>

      <div className="entry-cols">
        <div className="stack" style={{ minWidth: 0 }}>
          {/* 1. سطر البيع */}
          <div className="card" style={{ padding: 0 }}>
            <div className="sec-t"><span className="step">1</span><h2>سطر البيع</h2><span className="muted" style={{ marginInlineStart: 'auto', fontSize: 12.5 }}>Enter للتنقل · Enter على السعر يحفظ</span></div>
            <div className="modes">
              {MODES.map((m) => (
                <button key={m.id} className={'mode' + (mode === m.id ? ' on' : '') + (m.id === 'unload' ? ' un' : '')} onClick={() => { setMode(m.id); setTimeout(firstFocus, 0); }}>
                  {m.label}<small>{m.id.startsWith('import') && settings ? `+ رسوم ${pct(settings.import_fee_rate)}` : m.sub}</small>
                </button>
              ))}
            </div>
            <div className="fields">
              <div className="fld" style={{ flex: '2.2 1 220px' }}>
                <label>المشتري</label>
                {isUnload ? <div className="fake-in">9999 · تفريغ</div>
                  : <PartyPicker kind="buyers" value={buyer} onChange={setBuyer} inputRef={rBuyer} placeholder="الاسم أو الرقم" onEnter={() => rItem.current?.focus()} />}
                <div className="hint">{isUnload ? 'تالف / لم يُبع / أخذه المزارع' : buyerBal !== null ? <>مديونيته <b className="num">{jd(buyerBal)}</b> · <button className="link" style={{ fontSize: 11.5 }} onClick={() => setPay({ amount: '' })}>قبض سريع</button></> : ' '}</div>
              </div>
              <div className="fld" style={{ flex: '1.4 1 150px' }}>
                <label>الصنف</label>
                <PartyPicker kind="items" value={item} onChange={setItem} inputRef={rItem} placeholder="الصنف" onEnter={() => (byWeight ? rQtyInfo : rQty).current?.focus()} />
                <div className="hint">{item && remainingFor(item.name) !== undefined ? <>باقٍ منه <b className="num">{remainingFor(item.name)}</b> عبوة</> : ' '}</div>
              </div>
              {byWeight && (
                <div className="fld" style={{ flex: '0.8 1 80px' }}>
                  <label>العبوات</label>
                  <input ref={rQtyInfo} className="num" inputMode="decimal" value={qtyInfo} onChange={(e) => setQtyInfo(e.target.value)} onKeyDown={(e) => enterNext(e, rWeight)} />
                  <div className="hint">للعتالة</div>
                </div>
              )}
              <div className="fld" style={{ flex: '0.8 1 80px' }}>
                <label>{isUnload ? 'الصناديق' : byWeight ? 'الوزن' : 'العدد'}</label>
                {byWeight
                  ? <input ref={rWeight} className="num" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} onKeyDown={(e) => enterNext(e, rPrice)} />
                  : <input ref={rQty} className="num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => enterNext(e, isUnload ? undefined : rPrice, save)} />}
                <div className="hint">{byWeight ? 'كغم' : 'عبوة'}</div>
              </div>
              {!isUnload && (
                <div className="fld" style={{ flex: '0.9 1 90px' }}>
                  <label>السعر</label>
                  <input ref={rPrice} className="num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)}
                    onKeyDown={(e) => enterNext(e, chargesLocked ? undefined : rWages, save)} />
                  <div className="hint">{byWeight ? 'دينار/كغم' : 'دينار/عبوة'}</div>
                </div>
              )}
              {!chargesLocked && (
                <>
                  <div className="fld" style={{ flex: '0.8 1 80px' }}>
                    <label>أجور</label>
                    <input ref={rWages} className="num" inputMode="decimal" value={wages} onChange={(e) => setWages(e.target.value)} onKeyDown={(e) => enterNext(e, rMisc)} placeholder="0" />
                    <div className="hint">مرة للفاتورة</div>
                  </div>
                  <div className="fld" style={{ flex: '0.9 1 90px' }}>
                    <label>متفرقة</label>
                    <input ref={rMisc} className="num" inputMode="decimal" value={misc} onChange={(e) => setMisc(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} placeholder="0" />
                    <div className="hint"><button className="link" style={{ fontSize: 11.5 }} onClick={() => setMiscCalc('')}>احسب من الوزن</button></div>
                  </div>
                </>
              )}
              <div className="fld" style={{ flex: '0 0 auto' }}>
                <label>&nbsp;</label>
                <button className="btn primary save-btn" onClick={save}>حفظ ↵</button>
                <div className="hint"> </div>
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

            {stock.length > 0 && (
              <div className="chips">
                <span className="muted">أصناف الشحنة:</span>
                {stock.map((s) => (
                  <button key={s.item_name} className={'ichip' + (item?.name === s.item_name ? ' on' : '')}
                    onClick={() => { setItem(allItems.find((x) => x.name === s.item_name) ?? { id: null, name: s.item_name }); setTimeout(() => (byWeight ? rQtyInfo : rQty).current?.focus(), 0); }}>
                    {s.item_name} · <b className="num">{s.remaining}</b> باقٍ
                  </button>
                ))}
              </div>
            )}

            {preview && (
              <div className="calc">
                <div>الخام<b className="num">{jd(preview.gross)}</b></div>
                <div><span>العمولة <span className="num">{pct(farmer.commission_rate)}</span></span><b className="num">{jd(preview.commission)}</b></div>
                {preview.sellerFee > 0 && <div>البلدية<b className="num">{jd(preview.sellerFee)}</b></div>}
                {preview.taxAmount > 0 && <div>الضريبة<b className="num">{jd(preview.taxAmount)}</b></div>}
                <div>العتالة<b className="num">{jd(preview.porterage)}</b></div>
                <div className="net">صافي المزارع<b className="num">{jd(preview.netToFarmer)}</b></div>
                <div>على المشتري<b className="num">{jd(preview.buyerPrice)}</b></div>
              </div>
            )}
            {isUnload && <div className="alert warn" style={{ margin: '0 18px 16px' }}>التفريغ يخصم الصناديق من بضاعة الشحنة بلا سعر ولا أي أثر مالي.</div>}
          </div>

          {/* 2. سطور الفاتورة */}
          <div className="table-wrap">
            <div className="sec-t"><span className="step">2</span><h2>سطور الفاتورة</h2>{lines.length > 0 && <span className="badge acc num">{lines.length}</span>}</div>
            <table>
              <thead><tr><th style={{ width: 4, padding: 0 }}></th><th>المشتري</th><th>الصنف</th><th className="n">العدد</th><th className="n">الوزن</th><th className="n">السعر</th><th className="n">المبلغ</th><th></th></tr></thead>
              <tbody>
                {lines.length === 0 && <tr><td colSpan={8} className="empty">{farmer ? 'لا توجد سطور بعد — ابدأ بسطر البيع فوق' : 'ابدأ باختيار المزارع، ورقم الشحنة يُعبّأ تلقائياً'}</td></tr>}
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td className={'stripe ' + (l.unloaded && !l.price ? 'gr' : l.import_fee_rate ? 'a' : '')}><i /></td>
                    <td><div className="person"><Avatar name={l.buyer_name ?? ''} id={l.buyer_id} sm /><span><span className="muted num">{l.buyer_id}</span> {l.buyer_name}</span></div></td>
                    <td>{l.item_name} {l.import_fee_rate ? <span className="badge warn">مستورد</span> : null}</td>
                    <td className="n">{l.unloaded ? <span className="badge">تفريغ {qn(l.unloaded)}</span> : qn(l.qty || l.qty_info)}</td>
                    <td className="n">{qn(l.weight)}</td>
                    <td className="n">{l.price ? jd(l.price) : ''}</td>
                    <td className="n" style={{ fontWeight: 700 }}>{l.gross ? jd(l.gross) : ''}</td>
                    <td>{canDelete && <button className="btn sm danger" onClick={() => del(l.id)}>حذف</button>}</td>
                  </tr>
                ))}
              </tbody>
              {lines.length > 0 && t && (
                <tfoot><tr><td></td><td colSpan={2}>المجموع</td><td className="n">{qn(t.boxes)}</td><td></td><td></td><td className="n">{jd(t.gross)}</td><td></td></tr></tfoot>
              )}
            </table>
          </div>
        </div>

        {/* الجانب: التثبيت + الملخص */}
        <div className="stack">
          <div className="table-wrap">
            <div className="sec-t"><span className="step teal">✓</span><h2>تثبيت بضاعة الشحنة {shipment && <span className="num">{shipment}</span>}</h2></div>
            <table className="stk">
              <thead><tr><th>الصنف</th><th className="n">المثبّت</th><th className="n">المباع</th><th className="n">الباقي</th></tr></thead>
              <tbody>
                {stock.length === 0 && <tr><td colSpan={4} className="empty" style={{ padding: 18 }}>سجّل العدد الكامل لكل صنف دخل مع الشاحنة</td></tr>}
                {stock.map((s) => (
                  <tr key={s.item_name}>
                    <td><b>{s.item_name}</b> {s.carried > 0 && <span className="badge warn" style={{ fontSize: 10.5 }}>بيات {s.carried}</span>}
                      <div className="meter"><i style={{ width: (s.intake ? Math.min(100, (s.sold / s.intake) * 100) : 100) + '%', background: s.remaining < 0 ? 'var(--danger)' : undefined }} /></div></td>
                    <td className="n">{s.intake}</td><td className="n">{s.sold}</td>
                    <td className="n" style={{ fontWeight: 700, color: s.remaining < 0 ? 'var(--danger)' : s.remaining === 0 ? 'var(--muted)' : 'var(--warn)' }}>{s.remaining}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="addrow">
              <PartyPicker kind="items" value={inItem} onChange={setInItem} placeholder="الصنف…" onEnter={() => rInQty.current?.focus()} />
              <input ref={rInQty} className="num" placeholder="العدد" value={inQty} onChange={(e) => setInQty(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addIntake()} />
              <button className="btn" style={{ color: 'var(--accent)', background: 'var(--accent-soft)', borderColor: 'transparent' }} onClick={addIntake}>+ تثبيت</button>
            </div>
          </div>

          <div className="card" style={{ padding: 0 }}>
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
                  <div className="l"><span>متفرقة (رسوم البلدية) {chargesLocked && <Icon name="lock" size={12} />}</span><b className="num">− {jd(t?.wages2)}</b></div>
                </>
              )}
              {t?.importFee > 0 && <div className="l">رسوم المستورد <b className="num">+ {jd(t.importFee)}</b></div>}
              <div className="tot"><span>الصافي للمزارع</span><b className="num">{jd(t?.netToFarmer)}</b></div>
              {t && t.netToFarmer > 0 && <div className="words">{amountInWords(t.netToFarmer)}</div>}
              {chargesLocked && canDelete && !editCharges && (
                <button className="link" style={{ fontSize: 12, marginTop: 8 }} onClick={() => setEditCharges({ wages: String(t?.wages ?? 0), misc: String(t?.wages2 ?? 0) })}>تعديل الأجور والمتفرقة</button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
