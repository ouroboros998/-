import { useEffect, useMemo, useRef, useState } from 'react';
import { api, jd, qn, today, type Party } from '../api';
import { PartyPicker, enterNext, useToast } from '../components';
import { lineBreakdown } from '../../../shared/src/calc.ts';

type Mode = 'piece' | 'weight' | 'import_piece' | 'import_weight';
const MODES: { id: Mode; label: string }[] = [
  { id: 'piece', label: 'عادي (بالعبوة)' },
  { id: 'weight', label: 'وزن' },
  { id: 'import_piece', label: 'مستورد عادي' },
  { id: 'import_weight', label: 'مستورد وزن' },
];

const UNLOAD_BUYER = 9999;

export default function Sales({ onOpenInvoice, canDelete }: { onOpenInvoice: (farmerId: number, invoiceNo: number) => void; canDelete: boolean }) {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [farmer, setFarmer] = useState<any>(null);
  const [shipment, setShipment] = useState('');
  const [shipHint, setShipHint] = useState('');
  const [invoiceNo, setInvoiceNo] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>('piece');
  const [settings, setSettings] = useState<any>(null);

  const [buyer, setBuyer] = useState<any>(null);
  const [item, setItem] = useState<Party | null>(null);
  const [qty, setQty] = useState('');
  const [qtyInfo, setQtyInfo] = useState('');
  const [weight, setWeight] = useState('');
  const [price, setPrice] = useState('');
  const [wages, setWages] = useState('');
  const [wages2, setWages2] = useState('');

  const [lines, setLines] = useState<any[]>([]);
  const [totals, setTotals] = useState<any>(null);
  const [stock, setStock] = useState<any[]>([]);

  const rShip = useRef<HTMLInputElement>(null);
  const rBuyer = useRef<HTMLInputElement>(null);
  const rItem = useRef<HTMLInputElement>(null);
  const rQty = useRef<HTMLInputElement>(null);
  const rQtyInfo = useRef<HTMLInputElement>(null);
  const rWeight = useRef<HTMLInputElement>(null);
  const rPrice = useRef<HTMLInputElement>(null);
  const rWages = useRef<HTMLInputElement>(null);

  const byWeight = mode === 'weight' || mode === 'import_weight';
  const isImport = mode === 'import_piece' || mode === 'import_weight';
  // المشتري 9999 = تفريغ صناديق (تالفة، لم تُبع، أخذها المزارع): عدد فقط بلا سعر
  const isUnload = buyer?.id === UNLOAD_BUYER;

  // رقم الشحنة تلقائي عند اختيار المزارع؛ يُغيَّر يدوياً فقط لبضاعة بائتة من شحنة سابقة
  useEffect(() => {
    if (!farmer) { setShipment(''); setShipHint(''); return; }
    api(`/shipments/next?farmer_id=${farmer.id}&date=${date}`).then((r: any) => {
      setShipment(String(r.shipment_no));
      setShipHint(r.continuing ? 'شحنة اليوم' : r.last ? `جديدة (السابقة ${r.last})` : 'أول شحنة');
    });
  }, [farmer, date]);

  useEffect(() => { api('/settings').then(setSettings); }, []);

  // رقم الفاتورة يُحدد تلقائياً من المزارع والشحنة
  useEffect(() => {
    if (!farmer || !shipment) { setInvoiceNo(null); return; }
    api(`/invoices/resolve?farmer_id=${farmer.id}&shipment_no=${shipment}`).then((r: any) => setInvoiceNo(r.invoice_no));
  }, [farmer, shipment]);

  const refresh = () => {
    if (!farmer || !invoiceNo) { setLines([]); return; }
    api(`/reports/invoice/${farmer.id}/${invoiceNo}`).then((r: any) => { setLines(r.lines); setTotals(r.totals); });
    if (shipment) api(`/stock?farmer_id=${farmer.id}&shipment_no=${shipment}`).then(setStock);
  };
  useEffect(refresh, [farmer, invoiceNo]);

  const preview = useMemo(() => {
    if (!farmer || !buyer || !settings) return null;
    return lineBreakdown({
      qty: byWeight ? 0 : Number(qty) || 0,
      qty_info: byWeight ? Number(qtyInfo) || 0 : 0,
      weight: byWeight ? Number(weight) || 0 : 0,
      price: Number(price) || 0,
      commission_rate: farmer.commission_rate,
      seller_fee_rate: farmer.seller_fee_rate,
      buyer_fee_rate: buyer.buyer_fee_rate,
      tax_rate: settings.tax_rate,
      porterage: farmer.porterage,
      porterage_rate: settings.porterage_rate,
      import_fee_rate: isImport ? settings.import_fee_rate : 0,
      wages: Number(wages) || 0,
      wages2: Number(wages2) || 0,
    });
  }, [farmer, buyer, settings, qty, qtyInfo, weight, price, wages, wages2, byWeight, isImport]);

  const remainingFor = (name?: string) => stock.find((s) => s.item_name === name)?.remaining;

  const save = async () => {
    if (!farmer) return toast.err('اختر المزارع');
    if (!shipment) return toast.err('أدخل رقم الشحنة');
    if (!buyer) return toast.err('اختر المشتري');
    if (!item) return toast.err('اختر الصنف');
    if (isUnload) {
      if (!Number(qty)) return toast.err('أدخل عدد الصناديق المفرّغة');
    } else {
      if (!Number(price)) return toast.err('أدخل السعر');
      if (byWeight ? !Number(weight) : !Number(qty)) return toast.err(byWeight ? 'أدخل الوزن' : 'أدخل العدد');
    }
    const boxes = isUnload ? Number(qty) || 0 : byWeight ? Number(qtyInfo) || 0 : Number(qty) || 0;
    const rem = remainingFor(item.name);
    if (rem !== undefined && boxes > rem && !confirm(`المتبقي من ${item.name} في هذه الشحنة ${rem} عبوة فقط. هل تريد الحفظ؟`)) return;
    try {
      await api('/sales', {
        method: 'POST',
        body: isUnload ? {
          invoice_no: invoiceNo, farmer_id: farmer.id, shipment_no: Number(shipment), buyer_id: buyer.id,
          item_id: item.id, item_name: item.name, mode: 'piece', unloaded: Number(qty), date,
        } : {
          invoice_no: invoiceNo, farmer_id: farmer.id, shipment_no: Number(shipment), buyer_id: buyer.id,
          item_id: item.id, item_name: item.name, mode,
          qty: byWeight ? 0 : Number(qty), qty_info: byWeight ? Number(qtyInfo) || 0 : 0,
          weight: byWeight ? Number(weight) : 0, price: Number(price),
          wages: Number(wages) || 0, wages2: Number(wages2) || 0, date,
        },
      });
      setQty(''); setQtyInfo(''); setWeight(''); setPrice(''); setWages(''); setWages2('');
      setBuyer(null);
      refresh();
      setTimeout(() => rBuyer.current?.focus(), 0);
    } catch (e: any) { toast.err(e.message); }
  };

  const del = async (id: number) => {
    if (!confirm('حذف هذا السطر؟')) return;
    await api('/sales/' + id, { method: 'DELETE' });
    refresh();
  };

  const t = totals
    ? { gross: totals.gross, com: totals.commission, tax: totals.taxAmount, port: totals.porterage, wages: totals.wages + totals.wages2, net: totals.netToFarmer, boxes: totals.boxes }
    : { gross: 0, com: 0, tax: 0, port: 0, wages: 0, net: 0, boxes: 0 };

  return (
    <div className="stack">
      {toast.node}
      <div className="page-head">
        <div><h1>شاشة البيع</h1><div className="muted">Enter ينقلك للحقل التالي، وEnter على السعر يحفظ السطر</div></div>
        {farmer && invoiceNo && <button className="btn" onClick={() => onOpenInvoice(farmer.id, invoiceNo)}>طباعة الفاتورة</button>}
      </div>

      <div className="card">
        <div className="row">
          <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="f" style={{ flex: '2 1 240px' }}>المزارع
            <PartyPicker kind="farmers" value={farmer} onChange={setFarmer} placeholder="الاسم أو الرقم" autoFocus onEnter={() => rShip.current?.focus()} />
          </label>
          <label className="f" style={{ width: 100 }}>الشحنة
            <input ref={rShip} className="num" inputMode="numeric" value={shipment} onChange={(e) => { setShipment(e.target.value.replace(/\D/g, '')); setShipHint('يدوي: بضاعة بائتة'); }} onKeyDown={(e) => enterNext(e, rBuyer)} />
            {shipHint && <small className="muted" style={{ fontSize: 11 }}>{shipHint}</small>}
          </label>
          <div className="f" style={{ minWidth: 110 }}><span className="f">رقم الفاتورة</span>
            <div className="num" style={{ fontSize: 20, fontWeight: 700, paddingTop: 4 }}>{invoiceNo ?? '—'}</div>
          </div>
          {farmer && <div className="muted" style={{ fontSize: 13, paddingBottom: 8 }}>كمسيون {(farmer.commission_rate * 100).toFixed(0)}% · عتالة {farmer.porterage}</div>}
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <div className="seg">
            {MODES.map((m) => <button key={m.id} className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)}>{m.label}</button>)}
          </div>
          {isImport && <span className="badge acc">رسوم مستورد {(settings?.import_fee_rate * 100).toFixed(0)}% على المشتري</span>}
        </div>
      </div>

      <div className="card">
        <div className="row">
          <label className="f" style={{ flex: '2 1 220px' }}>المشتري
            <PartyPicker kind="buyers" value={buyer} onChange={setBuyer} inputRef={rBuyer} placeholder="الاسم أو الرقم" onEnter={() => rItem.current?.focus()} />
          </label>
          <label className="f" style={{ flex: '1 1 150px' }}>الصنف
            <PartyPicker kind="items" value={item} onChange={setItem} inputRef={rItem} onEnter={() => (byWeight && !isUnload ? rQtyInfo : rQty).current?.focus()} />
          </label>
          {isUnload ? (
            <label className="f" style={{ width: 150 }}>عدد الصناديق المفرّغة
              <input ref={rQty} className="num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} />
            </label>
          ) : !byWeight ? (
            <label className="f" style={{ width: 90 }}>العدد
              <input ref={rQty} className="num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => enterNext(e, rPrice)} />
            </label>
          ) : (
            <>
              <label className="f" style={{ width: 90 }}>عدد العبوات
                <input ref={rQtyInfo} className="num" inputMode="decimal" value={qtyInfo} onChange={(e) => setQtyInfo(e.target.value)} onKeyDown={(e) => enterNext(e, rWeight)} />
              </label>
              <label className="f" style={{ width: 100 }}>الوزن (كغم)
                <input ref={rWeight} className="num" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} onKeyDown={(e) => enterNext(e, rPrice)} />
              </label>
            </>
          )}
          {!isUnload && <><label className="f" style={{ width: 100 }}>السعر
            <input ref={rPrice} className="num" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} />
          </label>
          <label className="f" style={{ width: 90 }}>أجور
            <input ref={rWages} className="num" inputMode="decimal" value={wages} onChange={(e) => setWages(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} />
          </label>
          <label className="f" style={{ width: 90 }}>أجور 2
            <input className="num" inputMode="decimal" value={wages2} onChange={(e) => setWages2(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} />
          </label></>}
          <button className="btn primary" onClick={save}>حفظ السطر</button>
        </div>
        {item && remainingFor(item.name) !== undefined && (
          <div className={'alert ' + (remainingFor(item.name) <= 0 ? 'warn' : 'ok')} style={{ marginTop: 10 }}>
            المتبقي من {item.name} في الشحنة {shipment}: <b className="num">{remainingFor(item.name)}</b> عبوة
          </div>
        )}
        {isUnload && <div className="alert warn" style={{ marginTop: 10 }}>تفريغ: الصناديق تُخصم من بضاعة الشحنة بلا سعر ولا أي أثر مالي (تالفة، لم تُبع، أو أخذها المزارع).</div>}
        {preview && !isUnload && (
          <div className="row muted" style={{ marginTop: 10, fontSize: 13, gap: 18 }}>
            <span>الخام <b className="num">{jd(preview.gross)}</b></span>
            <span>العمولة <b className="num">{jd(preview.commission)}</b></span>
            <span>الضريبة <b className="num">{jd(preview.taxAmount)}</b></span>
            <span>العتالة <b className="num">{jd(preview.porterage)}</b></span>
            <span>صافي المزارع <b className="num pos">{jd(preview.netToFarmer)}</b></span>
            <span>على المشتري <b className="num">{jd(preview.buyerPrice)}</b></span>
          </div>
        )}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>المشتري</th><th>الصنف</th><th className="n">العدد</th><th className="n">الوزن</th><th className="n">السعر</th><th className="n">الخام</th><th className="n">العمولة</th><th className="n">الضريبة</th><th className="n">العتالة</th><th className="n">أجور</th><th className="n">الصافي</th><th></th></tr>
          </thead>
          <tbody>
            {lines.length === 0 && <tr><td colSpan={12} className="empty">{farmer && shipment ? 'لا توجد سطور في هذه الفاتورة بعد' : 'اختر المزارع والشحنة لبدء الفاتورة'}</td></tr>}
            {lines.map((l) => (
              <tr key={l.id}>
                <td>{l.buyer_id} - {l.buyer_name}</td>
                <td>{l.item_name} {l.import_fee_rate ? <span className="badge acc">مستورد</span> : null}</td>
                <td className="n">{l.unloaded ? <span className="badge">تفريغ {qn(l.unloaded)}</span> : qn(l.qty || l.qty_info)}</td>
                <td className="n">{qn(l.weight)}</td>
                <td className="n">{jd(l.price)}</td>
                <td className="n">{jd(l.gross)}</td>
                <td className="n">{jd(l.commission)}</td>
                <td className="n">{jd(l.taxAmount)}</td>
                <td className="n">{jd(l.porterage)}</td>
                <td className="n">{jd((l.wages || 0) + (l.wages2 || 0))}</td>
                <td className="n pos">{jd(l.netToFarmer)}</td>
                <td>{canDelete && <button className="btn sm danger" onClick={() => del(l.id)}>حذف</button>}</td>
              </tr>
            ))}
          </tbody>
          {lines.length > 0 && (
            <tfoot>
              <tr><td colSpan={2}>المجموع ({lines.length} سطر)</td><td className="n">{qn(t.boxes)}</td><td></td><td></td><td className="n">{jd(t.gross)}</td><td className="n">{jd(t.com)}</td><td className="n">{jd(t.tax)}</td><td className="n">{jd(t.port)}</td><td className="n">{jd(t.wages)}</td><td className="n pos">{jd(t.net)}</td><td></td></tr>
            </tfoot>
          )}
        </table>
      </div>

      {stock.length > 0 && (
        <div className="card">
          <h2>بضاعة الشحنة {shipment}</h2>
          <div className="row" style={{ gap: 8 }}>
            {stock.map((s) => (
              <span key={s.item_name} className={'badge ' + (s.remaining < 0 ? '' : 'acc')} style={s.remaining < 0 ? { background: 'var(--danger-soft)', color: 'var(--danger)' } : undefined}>
                {s.item_name}: دخل {s.intake} · بيع {s.sold} · باقي {s.remaining}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
