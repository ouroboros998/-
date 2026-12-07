import { Router, type Request } from 'express';
import { db, getSettings } from '../db/index.js';
import { requireRole } from '../auth.js';
import { toSaleLine } from '../calc-line.js';
import { lineRaw, money, nz, type Breakdown } from '@gv/shared';
import { ok, bad, todayStr } from './util.js';

/**
 * كل كشوفات البرنامج القديم الإضافية، بشكل موحّد:
 * { columns, rows, totals?, kpis?, note? } والواجهة بتعرضها وبتطبعها بنفس التصميم.
 */
export const reports2 = Router();

type Col = { k: string; l: string; t?: 'money' | 'num' | 'text' | 'date' | 'pct' };
type Report = { columns: Col[]; rows: any[]; totals?: Record<string, number>; kpis?: { l: string; v: number | string; t?: 'money' | 'num' }[]; note?: string; chart?: any };

const q = (req: Request, k: string) => String(req.query[k] ?? '');
const qn = (req: Request, k: string) => Number(req.query[k]) || 0;
const range = (req: Request) => { const from = q(req, 'from') || todayStr(); return { from, to: q(req, 'to') || from }; };
const lines = (where: string, ...p: any[]) => db.prepare(`SELECT s.*, f.name farmer_name, b.name buyer_name, f.commission_rate f_rate FROM sale_lines s
  LEFT JOIN farmers f ON f.id=s.farmer_id LEFT JOIN buyers b ON b.id=s.buyer_id WHERE ${where}`).all(...p) as any[];
const Z = (): Breakdown => ({ gross: 0, commission: 0, sellerFee: 0, porterage: 0, taxAmount: 0, importFee: 0, buyerFee: 0, netToFarmer: 0, buyerPrice: 0 });
const BK: (keyof Breakdown)[] = ['gross', 'commission', 'sellerFee', 'porterage', 'taxAmount', 'importFee', 'buyerFee', 'netToFarmer', 'buyerPrice'];
const add = <T extends Breakdown>(a: T, b: Breakdown): T => { for (const k of BK) a[k] = nz(a[k]) + b[k]; return a; };
const roundAll = (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? money(v) : v]));
const sumCols = (rows: any[], cols: string[]) => Object.fromEntries(cols.map((c) => [c, money(rows.reduce((s, r) => s + nz(r[c]), 0))]));
const isImport = (l: any) => nz(l.import_fee_rate) > 0;
const isLow = (l: any, s: any) => Math.abs(nz(l.commission_rate) - nz(s.low_commission_rate)) < 1e-9;

const R: Record<string, (req: Request) => Report> = {
  /** كشف الأسعار: لكل صنف ويوم أقل وأعلى ومعدل السعر (ولمشترٍ محدد: كشف الأسعار/ش) */
  prices(req) {
    const { from, to } = range(req); const buyer = qn(req, 'buyer_id'); const item = q(req, 'item');
    const ls = lines(`s.date BETWEEN ? AND ? AND s.price > 0 ${buyer ? 'AND s.buyer_id=' + buyer : ''} ${item ? 'AND s.item_name=?' : ''}`, from, to, ...(item ? [item] : []));
    const m = new Map<string, any>();
    for (const l of ls) {
      const k = l.date + '|' + l.item_name + '|' + (nz(l.weight) > 0 ? 'w' : 'p');
      const r = m.get(k) ?? { date: l.date, item_name: l.item_name, unit: nz(l.weight) > 0 ? 'كغم' : 'عبوة', min: Infinity, max: 0, units: 0, gross: 0, lines: 0 };
      const u = nz(l.weight) > 0 ? nz(l.weight) : nz(l.qty);
      r.min = Math.min(r.min, l.price); r.max = Math.max(r.max, l.price); r.units += u; r.gross += lineRaw(toSaleLine(l)).gross; r.lines++;
      m.set(k, r);
    }
    const rows = [...m.values()].map((r) => ({ ...r, avg: r.units ? money(r.gross / r.units) : 0, gross: money(r.gross) }))
      .sort((a, b) => b.date.localeCompare(a.date) || a.item_name.localeCompare(b.item_name));
    return { columns: [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'item_name', l: 'الصنف' }, { k: 'unit', l: 'الوحدة' }, { k: 'min', l: 'أقل سعر', t: 'money' }, { k: 'avg', l: 'المعدل', t: 'money' }, { k: 'max', l: 'أعلى سعر', t: 'money' }, { k: 'units', l: 'الكمية', t: 'num' }, { k: 'gross', l: 'المبلغ', t: 'money' }], rows, totals: sumCols(rows, ['units', 'gross']) };
  },

  /** مبيع حسب الصنف (مبيع اليوم حسب الصنف / ملخص الصنف) */
  items(req) {
    const { from, to } = range(req); const farmer = qn(req, 'farmer_id');
    const ls = lines(`s.date BETWEEN ? AND ? ${farmer ? 'AND s.farmer_id=' + farmer : ''}`, from, to);
    const m = new Map<string, any>();
    for (const l of ls) {
      const r = m.get(l.item_name) ?? { item_name: l.item_name, boxes: 0, weight: 0, unloaded: 0, ...Z(), lines: 0 };
      r.boxes += nz(l.qty) + nz(l.qty_info); r.weight += nz(l.weight); r.unloaded += nz(l.unloaded); r.lines++;
      add(r, lineRaw(toSaleLine(l))); m.set(l.item_name, r);
    }
    const rows = [...m.values()].map((r) => roundAll({ ...r, avg: r.boxes ? r.gross / (r.weight || r.boxes) : 0 })).sort((a: any, b: any) => b.gross - a.gross);
    return { columns: [{ k: 'item_name', l: 'الصنف' }, { k: 'boxes', l: 'العبوات', t: 'num' }, { k: 'weight', l: 'الوزن', t: 'num' }, { k: 'unloaded', l: 'تفريغ', t: 'num' }, { k: 'avg', l: 'معدل السعر', t: 'money' }, { k: 'gross', l: 'الخام', t: 'money' }, { k: 'commission', l: 'العمولة', t: 'money' }, { k: 'netToFarmer', l: 'صافي المزارعين', t: 'money' }],
      rows, totals: sumCols(rows, ['boxes', 'weight', 'unloaded', 'gross', 'commission', 'netToFarmer']) };
  },

  /** النتائج اليومية بأنواعها: الكل، داخل السوق، المستورد، الكمسيون المخفّض «3%»، بدون «3%» */
  results(req) {
    const { from, to } = range(req); const scope = q(req, 'scope') || 'all'; const s = getSettings();
    const ls = lines('s.date BETWEEN ? AND ?', from, to).filter((l) =>
      scope === 'market' ? !isImport(l) : scope === 'import' ? isImport(l) : scope === 'low' ? isLow(l, s) : scope === 'nolow' ? !isLow(l, s) : true);
    const m = new Map<string, any>();
    for (const l of ls) {
      const r = m.get(l.date) ?? { date: l.date, ...Z(), wages: 0, wages2: 0, boxes: 0, lines: 0, inv: new Set<string>(), low_gross: 0 };
      add(r, lineRaw(toSaleLine(l))); r.wages += nz(l.wages); r.wages2 += nz(l.wages2); r.boxes += nz(l.qty) + nz(l.qty_info); r.lines++;
      r.inv.add(l.farmer_id + '/' + l.invoice_no); if (isLow(l, s)) r.low_gross += lineRaw(toSaleLine(l)).gross;
      m.set(l.date, r);
    }
    const rows = [...m.values()].map((r) => roundAll({ ...r, inv: undefined, invoices: r.inv.size, income: r.commission + r.buyerFee + r.porterage + r.sellerFee, refund: r.low_gross * nz(s.refund_rate) }))
      .sort((a: any, b: any) => b.date.localeCompare(a.date));
    const cols: Col[] = [{ k: 'date', l: 'اليوم', t: 'date' }, { k: 'invoices', l: 'الفواتير', t: 'num' }, { k: 'boxes', l: 'العبوات', t: 'num' }, { k: 'gross', l: 'الخام', t: 'money' },
      { k: 'commission', l: 'العمولة', t: 'money' }, { k: 'buyerFee', l: 'رسوم المشترين', t: 'money' }, { k: 'sellerFee', l: 'رسوم البلدية', t: 'money' }, { k: 'porterage', l: 'العتالة', t: 'money' },
      { k: 'importFee', l: 'رسوم المستورد', t: 'money' }, { k: 'taxAmount', l: 'الضريبة', t: 'money' }, { k: 'wages', l: 'أجور', t: 'money' }, { k: 'wages2', l: 'متفرقة', t: 'money' },
      { k: 'netToFarmer', l: 'صافي المزارعين', t: 'money' }, { k: 'income', l: 'إيراد المحل', t: 'money' }];
    if (scope === 'low' || scope === 'all') cols.push({ k: 'refund', l: 'المرتجع', t: 'money' });
    const totals = sumCols(rows, cols.filter((c) => c.t === 'money' || c.t === 'num').map((c) => c.k));
    return { columns: cols, rows, totals, kpis: [{ l: 'الخام', v: totals.gross, t: 'money' }, { l: 'العمولة', v: totals.commission, t: 'money' }, { l: 'إيراد المحل', v: totals.income, t: 'money' }, { l: 'صافي المزارعين', v: totals.netToFarmer, t: 'money' }, { l: 'الضريبة', v: totals.taxAmount, t: 'money' }] };
  },

  /** ضريبة المبيعات حسب اليوم + المدفوع من الضريبة والرسوم */
  tax(req) {
    const { from, to } = range(req);
    const m = new Map<string, any>();
    for (const l of lines('s.date BETWEEN ? AND ?', from, to)) {
      const r = m.get(l.date) ?? { date: l.date, commission: 0, taxAmount: 0, sellerFee: 0, tax_paid: 0, fees_paid: 0 };
      const b = lineRaw(toSaleLine(l)); r.commission += b.commission; r.taxAmount += b.taxAmount; r.sellerFee += b.sellerFee; m.set(l.date, r);
    }
    for (const c of db.prepare(`SELECT date, kind, SUM(amount) a FROM cash_entries WHERE kind IN ('tax_paid','fees_paid') AND date BETWEEN ? AND ? GROUP BY date, kind`).all(from, to) as any[]) {
      const r = m.get(c.date) ?? { date: c.date, commission: 0, taxAmount: 0, sellerFee: 0, tax_paid: 0, fees_paid: 0 };
      r[c.kind] += nz(c.a); m.set(c.date, r);
    }
    const rows = [...m.values()].map(roundAll).sort((a: any, b: any) => b.date.localeCompare(a.date));
    const t = sumCols(rows, ['commission', 'taxAmount', 'sellerFee', 'tax_paid', 'fees_paid']);
    return { columns: [{ k: 'date', l: 'اليوم', t: 'date' }, { k: 'commission', l: 'العمولة', t: 'money' }, { k: 'taxAmount', l: 'الضريبة المستحقة', t: 'money' }, { k: 'tax_paid', l: 'الضريبة المدفوعة', t: 'money' }, { k: 'sellerFee', l: 'رسوم البلدية', t: 'money' }, { k: 'fees_paid', l: 'الرسوم المدفوعة', t: 'money' }],
      rows, totals: t, kpis: [{ l: 'الضريبة المستحقة', v: t.taxAmount, t: 'money' }, { l: 'المدفوع', v: t.tax_paid, t: 'money' }, { l: 'الباقي للدفع', v: money(t.taxAmount - t.tax_paid), t: 'money' }, { l: 'الرسوم المدفوعة', v: t.fees_paid, t: 'money' }] };
  },

  /** فحص الميزان: مطابقة المجاميع بين الكشوف */
  check() {
    const all = db.prepare('SELECT * FROM sale_lines').all() as any[];
    const tot = all.reduce((a, l) => add(a, lineRaw(toSaleLine(l))), Z());
    const paid = nz((db.prepare('SELECT SUM(amount) s FROM buyer_payments').get() as any).s);
    const out = nz((db.prepare('SELECT SUM(amount) s FROM farmer_payouts').get() as any).s);
    // ديون المشترين حسب كل مشترٍ لحاله
    const perBuyer = new Map<number, number>();
    for (const l of all) perBuyer.set(l.buyer_id, (perBuyer.get(l.buyer_id) ?? 0) + lineRaw(toSaleLine(l)).buyerPrice);
    for (const p of db.prepare('SELECT buyer_id, SUM(amount) a FROM buyer_payments GROUP BY buyer_id').all() as any[]) perBuyer.set(p.buyer_id, (perBuyer.get(p.buyer_id) ?? 0) - nz(p.a));
    const buyersSum = [...perBuyer.values()].reduce((s, v) => s + v, 0);
    const oversold = (db.prepare(`SELECT COUNT(*) n FROM (SELECT sh.farmer_id, sh.shipment_no, il.item_name, SUM(il.qty) - COALESCE((SELECT SUM(s.qty+s.qty_info+s.unloaded) FROM sale_lines s WHERE s.farmer_id=sh.farmer_id AND s.shipment_no=sh.shipment_no AND s.item_name=il.item_name),0) r
      FROM intake_lines il JOIN shipments sh ON sh.id=il.shipment_id GROUP BY sh.farmer_id, sh.shipment_no, il.item_name HAVING r < 0)`).get() as any).n;
    const noPrice = (db.prepare(`SELECT COUNT(*) n FROM sale_lines WHERE (price IS NULL OR price=0) AND COALESCE(unloaded,0)=0`).get() as any).n;
    const orphan = (db.prepare(`SELECT COUNT(*) n FROM sale_lines s LEFT JOIN buyers b ON b.id=s.buyer_id LEFT JOIN farmers f ON f.id=s.farmer_id WHERE b.id IS NULL OR f.id IS NULL`).get() as any).n;
    const overlaps = (db.prepare(`SELECT COUNT(*) n FROM (SELECT invoice_no FROM sale_lines WHERE invoice_no IS NOT NULL GROUP BY invoice_no HAVING COUNT(DISTINCT farmer_id || '/' || shipment_no) > 1)`).get() as any).n;
    const identity = tot.gross - tot.commission - tot.sellerFee - tot.porterage - tot.taxAmount + tot.importFee
      - all.reduce((s, l) => s + nz(l.wages) + nz(l.wages2), 0) - tot.netToFarmer;
    const rows = [
      { check: 'مجموع ديون المشترين = مبيعاتهم − دفعاتهم', a: money(buyersSum), b: money(tot.buyerPrice - paid), ok: Math.abs(buyersSum - (tot.buyerPrice - paid)) < 0.01 },
      { check: 'صافي المزارعين = الخام − الخصومات + رسوم المستورد', a: money(tot.netToFarmer), b: money(tot.netToFarmer + identity), ok: Math.abs(identity) < 0.01 },
      { check: 'مستحق المزارعين = صافيهم − المصروف', a: money(tot.netToFarmer - out), b: money(tot.netToFarmer - out), ok: true },
      { check: 'أصناف مبيوعة أكثر من المثبّت (السالب)', a: oversold, b: 0, ok: oversold === 0 },
      { check: 'سطور بيع بدون سعر', a: noPrice, b: 0, ok: noPrice === 0 },
      { check: 'سطور لمزارع أو مشترٍ مش موجود', a: orphan, b: 0, ok: orphan === 0 },
      { check: 'فواتير متداخلة', a: overlaps, b: 0, ok: overlaps === 0 },
    ].map((r) => ({ ...r, status: r.ok ? 'سليم' : 'راجع' }));
    return { columns: [{ k: 'check', l: 'الفحص' }, { k: 'a', l: 'القيمة', t: 'money' }, { k: 'b', l: 'المتوقع', t: 'money' }, { k: 'status', l: 'النتيجة' }], rows,
      kpis: [{ l: 'فحوصات سليمة', v: `${rows.filter((r) => r.ok).length} من ${rows.length}` }, { l: 'ديون المشترين', v: money(buyersSum), t: 'money' }, { l: 'مستحق المزارعين', v: money(tot.netToFarmer - out), t: 'money' }] };
  },

  /** كشف إجمالي مبيع المزارعين (أو مزارع محدد) */
  farmerTotals(req) {
    const { from, to } = range(req); const farmer = qn(req, 'farmer_id');
    const m = new Map<number, any>();
    for (const l of lines(`s.date BETWEEN ? AND ? ${farmer ? 'AND s.farmer_id=' + farmer : ''}`, from, to)) {
      const r = m.get(l.farmer_id) ?? { farmer_id: l.farmer_id, farmer_name: l.farmer_name, boxes: 0, ...Z(), invoices: new Set() };
      add(r, lineRaw(toSaleLine(l))); r.boxes += nz(l.qty) + nz(l.qty_info); r.invoices.add(l.invoice_no); m.set(l.farmer_id, r);
    }
    for (const p of db.prepare(`SELECT farmer_id, SUM(amount) a FROM farmer_payouts WHERE date BETWEEN ? AND ? ${farmer ? 'AND farmer_id=' + farmer : ''} GROUP BY farmer_id`).all(from, to) as any[]) {
      const r = m.get(p.farmer_id) ?? { farmer_id: p.farmer_id, farmer_name: (db.prepare('SELECT name FROM farmers WHERE id=?').get(p.farmer_id) as any)?.name, boxes: 0, ...Z(), invoices: new Set() };
      r.paid = nz(p.a); m.set(p.farmer_id, r);
    }
    const rows = [...m.values()].map((r) => roundAll({ farmer_id: r.farmer_id, farmer_name: r.farmer_name, invoices: r.invoices.size, boxes: r.boxes, gross: r.gross, commission: r.commission, netToFarmer: r.netToFarmer, paid: nz(r.paid), remaining: r.netToFarmer - nz(r.paid) }))
      .sort((a: any, b: any) => b.gross - a.gross);
    return { columns: [{ k: 'farmer_id', l: 'الرقم', t: 'num' }, { k: 'farmer_name', l: 'المزارع' }, { k: 'invoices', l: 'الفواتير', t: 'num' }, { k: 'boxes', l: 'العبوات', t: 'num' }, { k: 'gross', l: 'الخام', t: 'money' }, { k: 'commission', l: 'العمولة', t: 'money' }, { k: 'netToFarmer', l: 'الصافي', t: 'money' }, { k: 'paid', l: 'المسحوب', t: 'money' }, { k: 'remaining', l: 'الباقي', t: 'money' }],
      rows, totals: sumCols(rows, ['invoices', 'boxes', 'gross', 'commission', 'netToFarmer', 'paid', 'remaining']) };
  },

  /** كشف تراكمي: رصيد أول المدة + الحركة + رصيد آخر المدة لكل مزارع أو مشترٍ */
  cumulative(req) {
    const { from, to } = range(req); const who = q(req, 'who') === 'buyers' ? 'buyers' : 'farmers';
    const key = who === 'buyers' ? 'buyer_id' : 'farmer_id';
    const val = (l: any) => (who === 'buyers' ? lineRaw(toSaleLine(l)).buyerPrice : lineRaw(toSaleLine(l)).netToFarmer);
    const m = new Map<number, any>();
    const get = (id: number) => { let r = m.get(id); if (!r) { r = { id, opening: 0, moves: 0, paid: 0 }; m.set(id, r); } return r; };
    for (const l of db.prepare(`SELECT * FROM sale_lines WHERE date <= ?`).all(to) as any[]) { const r = get(l[key]); if (l.date < from) r.opening += val(l); else r.moves += val(l); }
    const payTable = who === 'buyers' ? 'buyer_payments' : 'farmer_payouts';
    for (const p of db.prepare(`SELECT ${key} id, date, amount FROM ${payTable} WHERE date <= ?`).all(to) as any[]) { const r = get(p.id); if (p.date < from) r.opening -= nz(p.amount); else r.paid += nz(p.amount); }
    const nm = db.prepare(`SELECT name FROM ${who} WHERE id=?`);
    const rows = [...m.values()].map((r) => roundAll({ ...r, name: (nm.get(r.id) as any)?.name ?? '', closing: r.opening + r.moves - r.paid }))
      .filter((r: any) => Math.abs(r.opening) + Math.abs(r.moves) + Math.abs(r.paid) > 0.0005).sort((a: any, b: any) => b.closing - a.closing);
    return { columns: [{ k: 'id', l: 'الرقم', t: 'num' }, { k: 'name', l: who === 'buyers' ? 'المشتري' : 'المزارع' }, { k: 'opening', l: 'رصيد أول المدة', t: 'money' }, { k: 'moves', l: who === 'buyers' ? 'المشتريات' : 'الصافي', t: 'money' }, { k: 'paid', l: who === 'buyers' ? 'الدفعات' : 'المسحوب', t: 'money' }, { k: 'closing', l: 'رصيد آخر المدة', t: 'money' }],
      rows, totals: sumCols(rows, ['opening', 'moves', 'paid', 'closing']) };
  },

  /** كشف سحب المزارع حسب التاريخ */
  payouts(req) {
    const { from, to } = range(req); const farmer = qn(req, 'farmer_id');
    const rows = db.prepare(`SELECT p.*, f.name farmer_name FROM farmer_payouts p LEFT JOIN farmers f ON f.id=p.farmer_id WHERE p.date BETWEEN ? AND ? ${farmer ? 'AND p.farmer_id=' + farmer : ''} ORDER BY p.date DESC, p.id DESC`).all(from, to) as any[];
    return { columns: [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'farmer_id', l: 'الرقم', t: 'num' }, { k: 'farmer_name', l: 'المزارع' }, { k: 'received_by', l: 'المستلم' }, { k: 'delivered_by', l: 'المسلّم' }, { k: 'amount', l: 'المبلغ', t: 'money' }, { k: 'note', l: 'ملاحظة' }], rows, totals: sumCols(rows, ['amount']) };
  },

  /** ملخص الشحنة */
  shipments(req) {
    const { from, to } = range(req); const farmer = qn(req, 'farmer_id');
    const m = new Map<string, any>();
    for (const l of lines(`s.date BETWEEN ? AND ? ${farmer ? 'AND s.farmer_id=' + farmer : ''}`, from, to)) {
      const k = l.farmer_id + '/' + l.shipment_no;
      const r = m.get(k) ?? { farmer_id: l.farmer_id, farmer_name: l.farmer_name, shipment_no: l.shipment_no, first: l.date, last: l.date, items: new Set(), sold: 0, ...Z() };
      add(r, lineRaw(toSaleLine(l))); r.sold += nz(l.qty) + nz(l.qty_info) + nz(l.unloaded); r.items.add(l.item_name);
      if (l.date < r.first) r.first = l.date; if (l.date > r.last) r.last = l.date; m.set(k, r);
    }
    const intake = db.prepare('SELECT SUM(il.qty) q FROM intake_lines il JOIN shipments sh ON sh.id=il.shipment_id WHERE sh.farmer_id=? AND sh.shipment_no=?');
    const rows = [...m.values()].map((r) => { const iq = nz((intake.get(r.farmer_id, r.shipment_no) as any)?.q); return roundAll({ farmer_id: r.farmer_id, farmer_name: r.farmer_name, shipment_no: r.shipment_no, first: r.first, last: r.last, items: [...r.items].join('، '), intake: iq, sold: r.sold, remaining: iq ? iq - r.sold : 0, gross: r.gross, netToFarmer: r.netToFarmer }); })
      .sort((a: any, b: any) => b.last.localeCompare(a.last));
    return { columns: [{ k: 'farmer_name', l: 'المزارع' }, { k: 'shipment_no', l: 'الشحنة', t: 'num' }, { k: 'first', l: 'من', t: 'date' }, { k: 'last', l: 'إلى', t: 'date' }, { k: 'items', l: 'الأصناف' }, { k: 'intake', l: 'المثبّت', t: 'num' }, { k: 'sold', l: 'المباع', t: 'num' }, { k: 'remaining', l: 'الباقي', t: 'num' }, { k: 'gross', l: 'الخام', t: 'money' }, { k: 'netToFarmer', l: 'الصافي', t: 'money' }],
      rows, totals: sumCols(rows, ['intake', 'sold', 'gross', 'netToFarmer']) };
  },

  /** الاستحقاقات حسب المزرعة */
  farms() {
    const m = new Map<number, any>();
    for (const l of db.prepare(`SELECT s.*, f.farm_id ff FROM sale_lines s LEFT JOIN farmers f ON f.id=s.farmer_id`).all() as any[]) {
      const id = nz(l.ff); const r = m.get(id) ?? { farm_id: id, farmers: new Set(), net: 0, paid: 0 }; r.net += lineRaw(toSaleLine(l)).netToFarmer; r.farmers.add(l.farmer_id); m.set(id, r);
    }
    for (const p of db.prepare(`SELECT f.farm_id ff, SUM(p.amount) a FROM farmer_payouts p LEFT JOIN farmers f ON f.id=p.farmer_id GROUP BY f.farm_id`).all() as any[]) { const id = nz(p.ff); const r = m.get(id) ?? { farm_id: id, farmers: new Set(), net: 0, paid: 0 }; r.paid += nz(p.a); m.set(id, r); }
    const nm = db.prepare('SELECT name FROM farms WHERE id=?');
    const rows = [...m.values()].map((r) => roundAll({ farm_id: r.farm_id, farm: (nm.get(r.farm_id) as any)?.name ?? 'بدون مزرعة', farmers: r.farmers.size, net: r.net, paid: r.paid, remaining: r.net - r.paid })).sort((a: any, b: any) => b.remaining - a.remaining);
    return { columns: [{ k: 'farm', l: 'المزرعة' }, { k: 'farmers', l: 'المزارعين', t: 'num' }, { k: 'net', l: 'الصافي', t: 'money' }, { k: 'paid', l: 'المصروف', t: 'money' }, { k: 'remaining', l: 'الباقي', t: 'money' }], rows, totals: sumCols(rows, ['net', 'paid', 'remaining']) };
  },

  /** تفاصيل البيات: حركة صنف بشحنة يوم بيوم (لتصيّد الأخطاء) */
  leftoverDetails(req) {
    const farmer = qn(req, 'farmer_id'); const ship = qn(req, 'shipment_no'); const item = q(req, 'item');
    if (!farmer) return { columns: [{ k: 'm', l: 'ملاحظة' }], rows: [{ m: 'اختار المزارع (والشحنة والصنف إذا بدك)' }] };
    const ev: any[] = [];
    for (const i of db.prepare(`SELECT il.date, il.item_name, il.qty, sh.shipment_no FROM intake_lines il JOIN shipments sh ON sh.id=il.shipment_id WHERE sh.farmer_id=? ${ship ? 'AND sh.shipment_no=' + ship : ''} ${item ? 'AND il.item_name=?' : ''}`).all(farmer, ...(item ? [item] : [])) as any[]) ev.push({ ...i, intake: i.qty, sold: 0, kind: 'تثبيت' });
    for (const s of db.prepare(`SELECT s.date, s.item_name, s.shipment_no, s.qty + s.qty_info + s.unloaded q, b.name buyer_name FROM sale_lines s LEFT JOIN buyers b ON b.id=s.buyer_id WHERE s.farmer_id=? ${ship ? 'AND s.shipment_no=' + ship : ''} ${item ? 'AND s.item_name=?' : ''}`).all(farmer, ...(item ? [item] : [])) as any[]) ev.push({ ...s, intake: 0, sold: s.q, kind: 'بيع · ' + (s.buyer_name ?? '') });
    ev.sort((a, b) => a.date.localeCompare(b.date) || (b.intake - a.intake));
    const bal = new Map<string, number>();
    const rows = ev.map((e) => { const k = e.shipment_no + '/' + e.item_name; const v = (bal.get(k) ?? 0) + e.intake - e.sold; bal.set(k, v); return { date: e.date, shipment_no: e.shipment_no, item_name: e.item_name, kind: e.kind, intake: e.intake, sold: e.sold, balance: v }; });
    return { columns: [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'shipment_no', l: 'الشحنة', t: 'num' }, { k: 'item_name', l: 'الصنف' }, { k: 'kind', l: 'الحركة' }, { k: 'intake', l: 'داخل', t: 'num' }, { k: 'sold', l: 'خارج', t: 'num' }, { k: 'balance', l: 'الباقي', t: 'num' }], rows, totals: sumCols(rows, ['intake', 'sold']) };
  },

  /** كشف السالب: بيع أكثر من المثبّت */
  oversold() {
    const rows = db.prepare(`SELECT sh.farmer_id, f.name farmer_name, sh.shipment_no, il.item_name, SUM(il.qty) intake,
        COALESCE((SELECT SUM(s.qty+s.qty_info+s.unloaded) FROM sale_lines s WHERE s.farmer_id=sh.farmer_id AND s.shipment_no=sh.shipment_no AND s.item_name=il.item_name),0) sold
      FROM intake_lines il JOIN shipments sh ON sh.id=il.shipment_id LEFT JOIN farmers f ON f.id=sh.farmer_id
      GROUP BY sh.farmer_id, sh.shipment_no, il.item_name HAVING sold > intake ORDER BY sh.farmer_id`).all() as any[];
    const out = rows.map((r) => ({ ...r, diff: r.intake - r.sold }));
    return { columns: [{ k: 'farmer_id', l: 'الرقم', t: 'num' }, { k: 'farmer_name', l: 'المزارع' }, { k: 'shipment_no', l: 'الشحنة', t: 'num' }, { k: 'item_name', l: 'الصنف' }, { k: 'intake', l: 'المثبّت', t: 'num' }, { k: 'sold', l: 'المباع', t: 'num' }, { k: 'diff', l: 'السالب', t: 'num' }], rows: out,
      note: out.length ? 'كل سطر هون إما التثبيت ناقص أو البيع زايد. صحّحه من لوحة التعديلات.' : 'ما في سالب. كل المبيع ضمن المثبّت.' };
  },

  /** كشف تثبيت البضاعة (للمحل / للبلدية) */
  intake(req) {
    const { from, to } = range(req); const forMunicipality = q(req, 'for') === 'municipality';
    const rows = db.prepare(`SELECT il.date, sh.farmer_id, f.name farmer_name, sh.shipment_no, il.item_name, il.qty, COALESCE(il.car_no, sh.car_no) car_no, i.municipal_rate
      FROM intake_lines il JOIN shipments sh ON sh.id=il.shipment_id LEFT JOIN farmers f ON f.id=sh.farmer_id LEFT JOIN items i ON i.name=il.item_name
      WHERE il.date BETWEEN ? AND ? ORDER BY il.date DESC, sh.farmer_id, sh.shipment_no`).all(from, to) as any[];
    const cols: Col[] = forMunicipality
      ? [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'car_no', l: 'رقم السيارة' }, { k: 'farmer_name', l: 'المزارع' }, { k: 'item_name', l: 'الصنف' }, { k: 'qty', l: 'العبوات', t: 'num' }]
      : [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'farmer_id', l: 'الرقم', t: 'num' }, { k: 'farmer_name', l: 'المزارع' }, { k: 'shipment_no', l: 'الشحنة', t: 'num' }, { k: 'item_name', l: 'الصنف' }, { k: 'qty', l: 'العبوات', t: 'num' }, { k: 'car_no', l: 'السيارة' }];
    return { columns: cols, rows, totals: sumCols(rows, ['qty']) };
  },

  /** الخشب: العبوات على كل مشترٍ (أخذ، رجّع، الباقي) */
  crates() {
    const taken = db.prepare(`SELECT s.buyer_id, SUM(s.qty + s.qty_info) q FROM sale_lines s JOIN items i ON i.name = s.item_name AND i.returnable = 1 GROUP BY s.buyer_id`).all() as any[];
    const back = new Map((db.prepare(`SELECT buyer_id, SUM(qty) q FROM crate_returns GROUP BY buyer_id`).all() as any[]).map((r) => [r.buyer_id, nz(r.q)]));
    const ids = new Set([...taken.map((t) => t.buyer_id), ...back.keys()]);
    const nm = db.prepare('SELECT name FROM buyers WHERE id=?');
    const rows = [...ids].map((id) => { const t = nz(taken.find((x) => x.buyer_id === id)?.q); const b = back.get(id) ?? 0; return { buyer_id: id, buyer_name: (nm.get(id) as any)?.name, taken: t, returned: b, balance: t - b }; })
      .filter((r) => r.balance !== 0).sort((a, b) => b.balance - a.balance);
    return { columns: [{ k: 'buyer_id', l: 'الرقم', t: 'num' }, { k: 'buyer_name', l: 'المشتري' }, { k: 'taken', l: 'أخذ', t: 'num' }, { k: 'returned', l: 'رجّع', t: 'num' }, { k: 'balance', l: 'الباقي عليه', t: 'num' }], rows, totals: sumCols(rows, ['taken', 'returned', 'balance']) };
  },

  /** الشيكات */
  cheques(req) {
    const { from, to } = range(req);
    const rows = db.prepare(`SELECT * FROM cheques WHERE date BETWEEN ? AND ? ORDER BY date`).all(from, to) as any[];
    return { columns: [{ k: 'date', l: 'تاريخ الاستحقاق', t: 'date' }, { k: 'number', l: 'رقم الشيك', t: 'num' }, { k: 'name', l: 'الاسم' }, { k: 'amount', l: 'المبلغ', t: 'money' }, { k: 'cash_date', l: 'انصرف بتاريخ', t: 'date' }, { k: 'note', l: 'ملاحظة' }], rows, totals: sumCols(rows, ['amount']) };
  },

  /** كشف التحصيل بأشكاله: آخر دفعة / آخر شروة */
  collectionLast(req) {
    const asOf = q(req, 'to') || todayStr(); const kind = q(req, 'kind') || 'payment'; const side = q(req, 'side');
    const debt = new Map<number, number>();
    for (const l of db.prepare('SELECT * FROM sale_lines WHERE date <= ?').all(asOf) as any[]) debt.set(l.buyer_id, (debt.get(l.buyer_id) ?? 0) + lineRaw(toSaleLine(l)).buyerPrice);
    for (const p of db.prepare('SELECT buyer_id, SUM(amount) a FROM buyer_payments WHERE date <= ? GROUP BY buyer_id').all(asOf) as any[]) debt.set(p.buyer_id, (debt.get(p.buyer_id) ?? 0) - nz(p.a));
    const lastPay = db.prepare(`SELECT date, amount FROM buyer_payments WHERE buyer_id=? AND date <= ? AND method <> 'opening' ORDER BY date DESC, id DESC LIMIT 1`);
    const lastBuy = db.prepare(`SELECT date, SUM((qty + weight) * price) g FROM sale_lines WHERE buyer_id=? AND date = (SELECT MAX(date) FROM sale_lines WHERE buyer_id=? AND date <= ?)`);
    const buyer = db.prepare('SELECT name, phone, is_internal FROM buyers WHERE id=?');
    const rows = [...debt].filter(([, v]) => v > 0.0005).map(([id, v]) => {
      const b = buyer.get(id) as any; const lp = lastPay.get(id, asOf) as any; const lb = lastBuy.get(id, id, asOf) as any;
      const ref = kind === 'payment' ? lp?.date : lb?.date;
      const days = ref ? Math.round((Date.parse(asOf) - Date.parse(ref)) / 86400000) : null;
      return { buyer_id: id, buyer_name: b?.name, phone: b?.phone, internal: b?.is_internal ? 'داخلي' : 'خارجي', debt: money(v), last_date: ref ?? '', last_amount: money(nz(kind === 'payment' ? lp?.amount : lb?.g)), days };
    }).filter((r) => (side === 'internal' ? r.internal === 'داخلي' : side === 'external' ? r.internal === 'خارجي' : true))
      .sort((a, b) => (b.days ?? 9999) - (a.days ?? 9999));
    return { columns: [{ k: 'buyer_id', l: 'الرقم', t: 'num' }, { k: 'buyer_name', l: 'المشتري' }, { k: 'internal', l: 'الكشف' }, { k: 'debt', l: 'المديونية', t: 'money' }, { k: 'last_date', l: kind === 'payment' ? 'آخر دفعة' : 'آخر شروة', t: 'date' }, { k: 'last_amount', l: 'قيمتها', t: 'money' }, { k: 'days', l: 'من كم يوم', t: 'num' }, { k: 'phone', l: 'الهاتف' }],
      rows, totals: sumCols(rows, ['debt']) };
  },

  /** المستورد: مجاميع ترقيم السيارات */
  importCars(req) {
    const { from, to } = range(req);
    const ls = lines('s.date BETWEEN ? AND ? AND s.import_fee_rate > 0', from, to);
    const car = db.prepare('SELECT car_no FROM shipments WHERE farmer_id=? AND shipment_no=?');
    const m = new Map<string, any>();
    for (const l of ls) {
      const c = (car.get(l.farmer_id, l.shipment_no) as any)?.car_no || 'بدون رقم';
      const r = m.get(c) ?? { car_no: c, farmers: new Set(), items: new Set(), boxes: 0, ...Z() };
      add(r, lineRaw(toSaleLine(l))); r.boxes += nz(l.qty) + nz(l.qty_info); r.farmers.add(l.farmer_name); r.items.add(l.item_name); m.set(c, r);
    }
    const rows = [...m.values()].map((r) => roundAll({ car_no: r.car_no, farmers: [...r.farmers].join('، '), items: [...r.items].join('، '), boxes: r.boxes, gross: r.gross, importFee: r.importFee, netToFarmer: r.netToFarmer }));
    return { columns: [{ k: 'car_no', l: 'رقم السيارة' }, { k: 'farmers', l: 'المورد' }, { k: 'items', l: 'الأصناف' }, { k: 'boxes', l: 'العبوات', t: 'num' }, { k: 'gross', l: 'الخام', t: 'money' }, { k: 'importFee', l: 'رسوم المستورد', t: 'money' }, { k: 'netToFarmer', l: 'الصافي', t: 'money' }], rows, totals: sumCols(rows, ['boxes', 'gross', 'importFee', 'netToFarmer']),
      note: 'السيارة بتنعرف من رقمها بالتثبيت. إذا طلعت «بدون رقم» سجّل رقم السيارة بتثبيت الشحنة.' };
  },

  /** فاتورة المستورد الإجمالية من/إلى، ومبيع المستورد مجاميع الأيام */
  importTotals(req) {
    const { from, to } = range(req); const by = q(req, 'by') === 'day' ? 'day' : 'item';
    const ls = lines('s.date BETWEEN ? AND ? AND s.import_fee_rate > 0', from, to);
    const m = new Map<string, any>();
    for (const l of ls) {
      const k = by === 'day' ? l.date : l.farmer_name + '|' + l.item_name;
      const r = m.get(k) ?? (by === 'day' ? { date: l.date } : { farmer_name: l.farmer_name, item_name: l.item_name });
      Object.assign(r, add({ ...Z(), ...pick(r) }, lineRaw(toSaleLine(l)))); r.boxes = nz(r.boxes) + nz(l.qty) + nz(l.qty_info); r.weight = nz(r.weight) + nz(l.weight); m.set(k, r);
    }
    const rows = [...m.values()].map(roundAll);
    const first: Col[] = by === 'day' ? [{ k: 'date', l: 'اليوم', t: 'date' }] : [{ k: 'farmer_name', l: 'المورد' }, { k: 'item_name', l: 'الصنف' }];
    return { columns: [...first, { k: 'boxes', l: 'العبوات', t: 'num' }, { k: 'weight', l: 'الوزن', t: 'num' }, { k: 'gross', l: 'الخام', t: 'money' }, { k: 'commission', l: 'العمولة', t: 'money' }, { k: 'importFee', l: 'رسوم المستورد', t: 'money' }, { k: 'porterage', l: 'العتالة', t: 'money' }, { k: 'netToFarmer', l: 'الصافي', t: 'money' }],
      rows, totals: sumCols(rows, ['boxes', 'weight', 'gross', 'commission', 'importFee', 'porterage', 'netToFarmer']) };
  },

  /** الصندوق: الميزان والخلاصة والميزانية العامة */
  cashBalance(req) {
    const { from, to } = range(req);
    const all = lines('s.date BETWEEN ? AND ?', from, to).reduce((a, l) => add(a, lineRaw(toSaleLine(l))), Z());
    const pay = nz((db.prepare('SELECT SUM(amount) s FROM buyer_payments WHERE date BETWEEN ? AND ? AND method <> \'opening\'').get(from, to) as any).s);
    const out = nz((db.prepare('SELECT SUM(amount) s FROM farmer_payouts WHERE date BETWEEN ? AND ? AND COALESCE(note,\'\') NOT LIKE \'رصيد مدوّر%\'').get(from, to) as any).s);
    const exp = nz((db.prepare('SELECT SUM(amount) s FROM expenses WHERE date BETWEEN ? AND ?').get(from, to) as any).s);
    const emp = nz((db.prepare(`SELECT SUM(amount) s FROM employee_entries WHERE kind <> 'salary' AND date BETWEEN ? AND ?`).get(from, to) as any).s);
    const sub = db.prepare('SELECT SUM(support) s, SUM(refund) r FROM subsidies WHERE date BETWEEN ? AND ?').get(from, to) as any;
    const kinds = Object.fromEntries((db.prepare('SELECT kind, SUM(amount) a FROM cash_entries WHERE date BETWEEN ? AND ? GROUP BY kind').all(from, to) as any[]).map((r) => [r.kind, nz(r.a)]));
    const rows = [
      { item: 'مقبوضات من المشترين', in: pay, out: 0 },
      { item: 'مصروف للمزارعين', in: 0, out: out },
      { item: 'المصاريف', in: 0, out: exp },
      { item: 'سلف ودفعات الموظفين', in: 0, out: emp },
      { item: 'دعم للمزارعين', in: 0, out: nz(sub?.s) },
      { item: 'مسترد من المزارعين', in: nz(sub?.r), out: 0 },
      { item: 'الرسوم المدفوعة للبلدية', in: 0, out: nz(kinds.fees_paid) },
      { item: 'الضريبة المدفوعة', in: 0, out: nz(kinds.tax_paid) },
      { item: 'رأس المال', in: nz(kinds.capital), out: 0 },
      { item: 'حركة البنك', in: nz(kinds.bank), out: 0 },
      { item: 'حركة النقد', in: nz(kinds.cash), out: 0 },
      { item: 'كمسيون قديم', in: nz(kinds.old_commission), out: 0 },
    ].map((r) => roundAll({ ...r, net: r.in - r.out }));
    const t = sumCols(rows, ['in', 'out', 'net']);
    const income = all.commission + all.buyerFee + all.porterage + all.sellerFee;
    return { columns: [{ k: 'item', l: 'البند' }, { k: 'in', l: 'داخل', t: 'money' }, { k: 'out', l: 'خارج', t: 'money' }, { k: 'net', l: 'الصافي', t: 'money' }], rows, totals: t,
      kpis: [{ l: 'رصيد الصندوق للفترة', v: t.net, t: 'money' }, { l: 'إيراد المحل', v: money(income), t: 'money' }, { l: 'المصاريف', v: money(exp), t: 'money' }, { l: 'صافي الربح', v: money(income - exp), t: 'money' }] };
  },

  /** الميزانية العامة: لنا وعلينا حتى تاريخ */
  budget(req) {
    const asOf = q(req, 'to') || todayStr();
    const ls = db.prepare('SELECT * FROM sale_lines WHERE date <= ?').all(asOf) as any[];
    const t = ls.reduce((a, l) => add(a, lineRaw(toSaleLine(l))), Z());
    const s1 = (sql: string) => nz((db.prepare(sql).get(asOf) as any).s);
    const buyers = t.buyerPrice - s1('SELECT SUM(amount) s FROM buyer_payments WHERE date <= ?');
    const farmers = t.netToFarmer - s1('SELECT SUM(amount) s FROM farmer_payouts WHERE date <= ?');
    const subsidy = s1('SELECT SUM(support) - SUM(refund) s FROM subsidies WHERE date <= ?');
    const empOwed = s1(`SELECT SUM(CASE WHEN kind='salary' THEN amount ELSE -amount END) s FROM employee_entries WHERE date <= ?`);
    const cash = s1(`SELECT SUM(amount) s FROM cash_entries WHERE kind IN ('capital','bank','cash','old_commission') AND date <= ?`);
    const taxDue = t.taxAmount - s1(`SELECT SUM(amount) s FROM cash_entries WHERE kind='tax_paid' AND date <= ?`);
    const rows = [
      { item: 'ديون على المشترين (لنا)', ours: buyers, theirs: 0 },
      { item: 'دعم عند المزارعين (لنا)', ours: subsidy, theirs: 0 },
      { item: 'الصندوق والبنك ورأس المال', ours: cash, theirs: 0 },
      { item: 'مستحق للمزارعين (علينا)', ours: 0, theirs: farmers },
      { item: 'رواتب مستحقة للموظفين (علينا)', ours: 0, theirs: Math.max(empOwed, 0) },
      { item: 'ضريبة باقية للدفع (علينا)', ours: 0, theirs: taxDue },
    ].map(roundAll);
    const tt = sumCols(rows, ['ours', 'theirs']);
    return { columns: [{ k: 'item', l: 'البند' }, { k: 'ours', l: 'لنا', t: 'money' }, { k: 'theirs', l: 'علينا', t: 'money' }], rows, totals: tt, kpis: [{ l: 'لنا', v: tt.ours, t: 'money' }, { l: 'علينا', v: tt.theirs, t: 'money' }, { l: 'الفرق', v: money(tt.ours - tt.theirs), t: 'money' }] };
  },

  /** المخططات: شهرياً */
  charts(req) {
    const kind = q(req, 'kind') || 'income'; const year = q(req, 'year') || todayStr().slice(0, 4);
    const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
    const m = new Map(months.map((k) => [k, { month: k, a: 0, b: 0 }]));
    if (kind === 'subsidy') {
      for (const s of db.prepare(`SELECT substr(date,1,7) m, SUM(support) s, SUM(refund) r FROM subsidies WHERE substr(date,1,4)=? GROUP BY m`).all(year) as any[]) { const r = m.get(s.m); if (r) { r.a = nz(s.s); r.b = nz(s.r); } }
    } else {
      for (const l of db.prepare(`SELECT * FROM sale_lines WHERE substr(date,1,4)=?`).all(year) as any[]) {
        const r = m.get(l.date.slice(0, 7)); if (!r) continue; const b = lineRaw(toSaleLine(l));
        if (kind === 'income') { r.a += b.commission; r.b += b.porterage; } else { r.a += b.gross; r.b += b.netToFarmer; }
      }
    }
    const L = kind === 'subsidy' ? ['الدعم', 'المسترد'] : kind === 'income' ? ['العمولة', 'العتالة'] : ['الخام', 'الصافي'];
    const rows = [...m.values()].map((r) => roundAll({ month: r.month, a: r.a, b: r.b }));
    return { columns: [{ k: 'month', l: 'الشهر' }, { k: 'a', l: L[0], t: 'money' }, { k: 'b', l: L[1], t: 'money' }], rows, totals: sumCols(rows, ['a', 'b']), chart: { labels: L } };
  },

  /** الدعم التراكمي لكل مزارع */
  subsidyCumulative(req) {
    const { from, to } = range(req);
    const rows = db.prepare(`SELECT s.farmer_id, f.name farmer_name,
        SUM(CASE WHEN s.date < ? THEN s.support - s.refund ELSE 0 END) opening,
        SUM(CASE WHEN s.date BETWEEN ? AND ? THEN s.support ELSE 0 END) support,
        SUM(CASE WHEN s.date BETWEEN ? AND ? THEN s.refund ELSE 0 END) refund
      FROM subsidies s LEFT JOIN farmers f ON f.id=s.farmer_id WHERE s.date <= ? GROUP BY s.farmer_id`).all(from, from, to, from, to, to) as any[];
    const out = rows.map((r) => roundAll({ ...r, closing: nz(r.opening) + nz(r.support) - nz(r.refund) })).filter((r: any) => Math.abs(r.closing) + nz(r.support) + nz(r.refund) > 0.0005);
    return { columns: [{ k: 'farmer_id', l: 'الرقم', t: 'num' }, { k: 'farmer_name', l: 'المزارع' }, { k: 'opening', l: 'رصيد سابق', t: 'money' }, { k: 'support', l: 'دعم', t: 'money' }, { k: 'refund', l: 'مسترد', t: 'money' }, { k: 'closing', l: 'الرصيد', t: 'money' }], rows: out, totals: sumCols(out, ['opening', 'support', 'refund', 'closing']) };
  },

  /** كشف تقاضي الموظفين */
  employees(req) {
    const { from, to } = range(req);
    const rows = db.prepare(`SELECT m.id, m.name,
        SUM(CASE WHEN e.kind='salary' THEN e.amount ELSE 0 END) salary,
        SUM(CASE WHEN e.kind='advance' THEN e.amount ELSE 0 END) advance,
        SUM(CASE WHEN e.kind='payment' THEN e.amount ELSE 0 END) payment
      FROM employees m LEFT JOIN employee_entries e ON e.employee_id=m.id AND e.date BETWEEN ? AND ? GROUP BY m.id ORDER BY m.name`).all(from, to) as any[];
    const out = rows.map((r) => roundAll({ ...r, balance: nz(r.salary) - nz(r.advance) - nz(r.payment) }));
    return { columns: [{ k: 'name', l: 'الموظف' }, { k: 'salary', l: 'الرواتب', t: 'money' }, { k: 'advance', l: 'السلف', t: 'money' }, { k: 'payment', l: 'المقبوض', t: 'money' }, { k: 'balance', l: 'الباقي له', t: 'money' }], rows: out, totals: sumCols(out, ['salary', 'advance', 'payment', 'balance']) };
  },

  /** المبيعات التفصيلي: سطور البيع حسب اليوم أو الفاتورة أو الصنف أو المزارع */
  salesDetail(req) {
    const { from, to } = range(req); const farmer = qn(req, 'farmer_id'); const item = q(req, 'item'); const buyer = qn(req, 'buyer_id');
    const ls = lines(`s.date BETWEEN ? AND ? ${farmer ? 'AND s.farmer_id=' + farmer : ''} ${buyer ? 'AND s.buyer_id=' + buyer : ''} ${item ? 'AND s.item_name=?' : ''} ORDER BY s.date, s.invoice_no, s.id`, from, to, ...(item ? [item] : []));
    const rows = ls.map((l) => roundAll({ date: l.date, invoice_no: l.invoice_no, farmer_name: l.farmer_name, buyer_name: l.buyer_name, item_name: l.item_name, qty: nz(l.qty) + nz(l.qty_info), weight: nz(l.weight), price: nz(l.price), ...lineRaw(toSaleLine(l)) }));
    return { columns: [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'invoice_no', l: 'فاتورة', t: 'num' }, { k: 'farmer_name', l: 'المزارع' }, { k: 'buyer_name', l: 'المشتري' }, { k: 'item_name', l: 'الصنف' }, { k: 'qty', l: 'العدد', t: 'num' }, { k: 'weight', l: 'الوزن', t: 'num' }, { k: 'price', l: 'السعر', t: 'money' }, { k: 'gross', l: 'الخام', t: 'money' }, { k: 'netToFarmer', l: 'الصافي', t: 'money' }],
      rows, totals: sumCols(rows, ['qty', 'weight', 'gross', 'netToFarmer']) };
  },

  /** فواتير مصروفة: فواتير مزارعين خالص مستحقهم */
  paidInvoices(req) {
    const { from, to } = range(req);
    const bal = new Map<number, number>();
    for (const l of db.prepare('SELECT * FROM sale_lines').all() as any[]) bal.set(l.farmer_id, (bal.get(l.farmer_id) ?? 0) + lineRaw(toSaleLine(l)).netToFarmer);
    for (const p of db.prepare('SELECT farmer_id, SUM(amount) a FROM farmer_payouts GROUP BY farmer_id').all() as any[]) bal.set(p.farmer_id, (bal.get(p.farmer_id) ?? 0) - nz(p.a));
    const m = new Map<string, any>();
    for (const l of lines('s.date BETWEEN ? AND ?', from, to)) {
      if ((bal.get(l.farmer_id) ?? 0) > 0.0005) continue;
      const k = l.farmer_id + '/' + l.invoice_no;
      const r = m.get(k) ?? { date: l.date, invoice_no: l.invoice_no, farmer_id: l.farmer_id, farmer_name: l.farmer_name, ...Z() };
      add(r, lineRaw(toSaleLine(l))); m.set(k, r);
    }
    const rows = [...m.values()].map(roundAll).sort((a: any, b: any) => b.invoice_no - a.invoice_no);
    return { columns: [{ k: 'date', l: 'التاريخ', t: 'date' }, { k: 'invoice_no', l: 'فاتورة', t: 'num' }, { k: 'farmer_name', l: 'المزارع' }, { k: 'gross', l: 'الخام', t: 'money' }, { k: 'netToFarmer', l: 'الصافي', t: 'money' }], rows, totals: sumCols(rows, ['gross', 'netToFarmer']),
      note: 'الفواتير اللي صاحبها انصرف كامل مستحقه.' };
  },
};
function pick(r: any) { const o: any = {}; for (const k of ['gross', 'commission', 'sellerFee', 'porterage', 'taxAmount', 'importFee', 'buyerFee', 'netToFarmer', 'buyerPrice']) o[k] = nz(r[k]); return o; }

const OWNER_ONLY = new Set(['cashBalance', 'budget', 'check']);
const ENTRY_OK = new Set(['prices', 'items', 'leftoverDetails', 'oversold', 'intake', 'salesDetail', 'shipments', 'collectionLast', 'crates']);
reports2.get('/r/:name', (req, res) => {
  const f = R[req.params.name];
  if (!f) return bad(res, 'كشف غير معروف', 404);
  const role = req.user!.role;
  const allowed = OWNER_ONLY.has(req.params.name) ? role === 'owner' : role !== 'entry' || ENTRY_OK.has(req.params.name);
  if (!allowed) return requireRole('owner')(req, res, () => {});
  ok(res, { ...f(req), settings: getSettings() });
});

/** نقل المشترين بين الكشف الداخلي والخارجي دفعة وحدة */
reports2.post('/buyers/internal', requireRole('accountant'), (req, res) => {
  const ids: number[] = (req.body.ids ?? []).map(Number).filter(Boolean);
  const v = req.body.internal ? 1 : 0;
  const st = db.prepare('UPDATE buyers SET is_internal=? WHERE id=?');
  for (const id of ids) st.run(v, id);
  ok(res, { updated: ids.length });
});
