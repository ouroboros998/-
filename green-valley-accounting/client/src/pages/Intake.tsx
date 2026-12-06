import { useEffect, useRef, useState } from 'react';
import { api, today, type Party } from '../api';
import { PartyPicker, enterNext, useToast } from '../components';

/** تثبيت البضاعة: تسجيل العبوات الداخلة لكل صنف وشحنة */
export default function Intake() {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [farmer, setFarmer] = useState<any>(null);
  const [shipment, setShipment] = useState('');
  const [car, setCar] = useState('');
  const [item, setItem] = useState<Party | null>(null);
  const [qty, setQty] = useState('');
  const [stock, setStock] = useState<any[]>([]);
  const rShip = useRef<HTMLInputElement>(null);
  const rCar = useRef<HTMLInputElement>(null);
  const rItem = useRef<HTMLInputElement>(null);
  const rQty = useRef<HTMLInputElement>(null);

  // الشحنة تلقائية: شحنة اليوم إن وُجدت، وإلا التالية. تُغيَّر يدوياً للبضاعة البائتة فقط.
  useEffect(() => {
    if (!farmer) { setShipment(''); return; }
    api(`/shipments/next?farmer_id=${farmer.id}&date=${date}`).then((r: any) => setShipment(String(r.shipment_no)));
  }, [farmer, date]);

  const load = () => {
    if (farmer && shipment) api(`/stock?farmer_id=${farmer.id}&shipment_no=${shipment}`).then(setStock);
    else setStock([]);
  };
  useEffect(load, [farmer, shipment]);

  const save = async () => {
    if (!farmer || !shipment || !item || !Number(qty)) return toast.err('أكمل المزارع والشحنة والصنف والعدد');
    try {
      const ship: any = await api('/shipments', { method: 'POST', body: { farmer_id: farmer.id, shipment_no: Number(shipment), date, car_no: car || null } });
      await api('/intake', { method: 'POST', body: { shipment_id: ship.id, item_id: item.id, item_name: item.name, qty: Number(qty), date, car_no: car || null } });
      toast.ok(`ثُبّت ${qty} عبوة ${item.name}`);
      setQty(''); setItem(null); load();
      setTimeout(() => rItem.current?.focus(), 0);
    } catch (e: any) { toast.err(e.message); }
  };

  return (
    <div className="stack split-a">
      {toast.node}
      <div className="page-head"><div><h1>تثبيت البضاعة</h1><div className="muted">سجّل عدد العبوات الداخلة من كل شحنة قبل البيع</div></div></div>
      <div className="card side-form">
        <div className="row">
          <label className="f" style={{ width: 150 }}>التاريخ<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="f" style={{ flex: '2 1 240px' }}>المزارع
            <PartyPicker kind="farmers" value={farmer} onChange={setFarmer} autoFocus placeholder="الاسم أو الرقم" onEnter={() => rShip.current?.focus()} />
          </label>
          <label className="f" style={{ width: 100 }}>الشحنة
            <input ref={rShip} className="num" value={shipment} onChange={(e) => setShipment(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => enterNext(e, rCar)} />
          </label>
          <label className="f" style={{ width: 130 }}>رقم السيارة
            <input ref={rCar} value={car} onChange={(e) => setCar(e.target.value)} onKeyDown={(e) => enterNext(e, rItem)} />
          </label>
        </div>
        <div className="row" style={{ marginTop: 12 }}>
          <label className="f" style={{ flex: '1 1 200px' }}>الصنف
            <PartyPicker kind="items" value={item} onChange={setItem} inputRef={rItem} onEnter={() => rQty.current?.focus()} />
          </label>
          <label className="f" style={{ width: 110 }}>عدد العبوات
            <input ref={rQty} className="num" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => enterNext(e, undefined, save)} />
          </label>
          <button className="btn primary" onClick={save}>تثبيت</button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>الصنف</th><th className="n">الداخل</th><th className="n">المباع</th><th className="n">الباقي</th></tr></thead>
          <tbody>
            {stock.length === 0 && <tr><td colSpan={4} className="empty">اختر المزارع والشحنة لعرض البضاعة</td></tr>}
            {stock.map((s) => (
              <tr key={s.item_name}><td>{s.item_name}</td><td className="n">{s.intake}</td><td className="n">{s.sold}</td>
                <td className={'n ' + (s.remaining < 0 ? 'neg' : 'pos')}>{s.remaining}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
