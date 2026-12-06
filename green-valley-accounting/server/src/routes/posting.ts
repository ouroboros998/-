import { Router, type Request, type Response, type NextFunction } from 'express';
import { db, audit, getSettings, UNLOAD_BUYER } from '../db/index.js';
import { requireRole, verifyPassword } from '../auth.js';
import { toSaleLine } from '../calc-line.js';
import { sumLines, lineBreakdown, money, nz } from '@gv/shared';
import { ok, bad, uid, todayStr } from './util.js';

/** الترحيل اليومي، كشف البيات، ولوحة التعديلات */
export const posting = Router();

export const isClosed = (date: string) => !!db.prepare('SELECT 1 FROM day_closings WHERE date=?').get(date);

/**
 * يمنع مدخل البيانات من الإضافة أو الحذف على يوم مرحّل.
 * المحاسب وصاحب العمل يعدّلون بعد الترحيل (لوحة التعديلات) والتعديل مسجّل باسمهم.
 */
export function guardClosedDay(dateOf: (req: Request) => string | null) {
  return (req: Request, res: Response, next: NextFunction) => {
    const date = dateOf(req);
    if (date && isClosed(date) && req.user?.role === 'entry')
      return bad(res, `يوم ${date} مرحّل. التعديل عليه من لوحة التعديلات بصلاحية محاسب.`, 403);
    next();
  };
}

/* ---------- الترحيل ---------- */
posting.get('/posting', (_req, res) => {
  ok(res, db.prepare(`SELECT d.*, u.display_name closed_by_name FROM day_closings d LEFT JOIN users u ON u.id=d.closed_by ORDER BY d.date DESC LIMIT 60`).all());
});
posting.get('/posting/:date/preview', requireRole('accountant'), (req, res) => {
  const date = req.params.date;
  const lines = db.prepare('SELECT * FROM sale_lines WHERE date=?').all(date) as any[];
  const sum = sumLines(lines.map(toSaleLine));
  const invoices = (db.prepare(`SELECT COUNT(DISTINCT invoice_no || '/' || farmer_id) n FROM sale_lines WHERE date=? AND invoice_no IS NOT NULL`).get(date) as any).n;
  const payments = (db.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM buyer_payments WHERE date=?').get(date) as any);
  const payouts = (db.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM farmer_payouts WHERE date=?').get(date) as any);
  // تنبيهات قبل الترحيل: بيع أكثر من الداخل، سطور بلا سعر
  const oversold = db.prepare(`
    SELECT s.farmer_id, f.name farmer, s.shipment_no, s.item_name,
      COALESCE((SELECT SUM(i.qty) FROM intake_lines i JOIN shipments sh ON sh.id=i.shipment_id
                WHERE sh.farmer_id=s.farmer_id AND sh.shipment_no=s.shipment_no AND i.item_name=s.item_name),0) intake,
      SUM(s.qty + s.qty_info + s.unloaded) sold
    FROM sale_lines s LEFT JOIN farmers f ON f.id=s.farmer_id
    WHERE s.date=? GROUP BY s.farmer_id, s.shipment_no, s.item_name HAVING intake > 0 AND sold > intake`).all(date);
  const noPrice = (db.prepare(`SELECT COUNT(*) n FROM sale_lines WHERE date=? AND price=0 AND buyer_id<>? AND unloaded=0`).get(date, UNLOAD_BUYER) as any).n;
  ok(res, {
    date, closed: isClosed(date), lines: lines.length, invoices,
    gross: sum.gross, commission: sum.commission, net: sum.netToFarmer,
    payments: { count: payments.n, total: money(payments.s) },
    payouts: { count: payouts.n, total: money(payouts.s) },
    warnings: { oversold, noPrice },
  });
});
/** ترحيل يوم: يتطلب إعادة كلمة سر المستخدم كما في البرنامج القديم */
posting.post('/posting/:date', requireRole('accountant'), (req, res) => {
  const date = req.params.date;
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(uid(req)) as any;
  if (!u || !verifyPassword(String(req.body.password ?? ''), u.password_hash)) {
    audit('day_closings', null, 'update', null, { attempt: 'wrong_password', date }, uid(req));
    return bad(res, 'كلمة السر غير صحيحة', 403);
  }
  if (isClosed(date)) return bad(res, 'هذا اليوم مرحّل مسبقاً');
  const lines = db.prepare('SELECT * FROM sale_lines WHERE date=?').all(date) as any[];
  const summary = { lines: lines.length, ...sumLines(lines.map(toSaleLine)) };
  db.prepare('INSERT INTO day_closings (date, closed_by, summary) VALUES (?,?,?)').run(date, uid(req), JSON.stringify(summary));
  audit('day_closings', null, 'insert', null, { date, ...summary }, uid(req));
  ok(res, { date, closed: true, summary });
});
/** إلغاء ترحيل يوم: صاحب العمل فقط */
posting.delete('/posting/:date', requireRole('owner'), (req, res) => {
  const date = req.params.date;
  if (!isClosed(date)) return bad(res, 'اليوم غير مرحّل');
  db.prepare('DELETE FROM day_closings WHERE date=?').run(date);
  audit('day_closings', null, 'delete', { date }, null, uid(req));
  ok(res, { date, closed: false });
});

/* ---------- كشف البيات: البضاعة الباقية لكل مزارع وشحنة وصنف ---------- */
posting.get('/reports/leftover', (_req, res) => {
  const intake = db.prepare(`SELECT sh.farmer_id, sh.shipment_no, i.item_name, SUM(i.qty) q, MAX(i.date) last_date
    FROM intake_lines i JOIN shipments sh ON sh.id=i.shipment_id GROUP BY sh.farmer_id, sh.shipment_no, i.item_name`).all() as any[];
  const sold = db.prepare(`SELECT farmer_id, shipment_no, item_name, SUM(qty + qty_info + unloaded) q
    FROM sale_lines WHERE shipment_no IS NOT NULL GROUP BY farmer_id, shipment_no, item_name`).all() as any[];
  const soldMap = new Map(sold.map((s) => [`${s.farmer_id}/${s.shipment_no}/${s.item_name}`, nz(s.q)]));
  const names = new Map((db.prepare('SELECT id, name FROM farmers').all() as any[]).map((f) => [f.id, f.name]));
  ok(res, intake
    .map((i) => {
      const s = soldMap.get(`${i.farmer_id}/${i.shipment_no}/${i.item_name}`) ?? 0;
      return { farmer_id: i.farmer_id, farmer: names.get(i.farmer_id) ?? '', shipment_no: i.shipment_no, item_name: i.item_name, intake: nz(i.q), sold: s, remaining: nz(i.q) - s, last_date: i.last_date };
    })
    .filter((r) => r.remaining !== 0)
    .sort((a, b) => a.farmer.localeCompare(b.farmer, 'ar') || a.shipment_no - b.shipment_no));
});

/* ---------- لوحة التعديلات: تعديل سطر بيع بعد إدخاله أو ترحيله ---------- */
posting.put('/sales/:id', (req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM sale_lines WHERE id=?').get(id) as any;
  if (!before) return bad(res, 'غير موجود', 404);
  // مدخل البيانات يعدّل سطور الأيام غير المرحّلة فقط، والمرحّل للمحاسب
  if (req.user?.role === 'entry' && (isClosed(before.date) || (req.body.date && isClosed(req.body.date))))
    return bad(res, `يوم ${before.date} مرحّل. التعديل عليه من لوحة التعديلات بصلاحية محاسب.`, 403);
  const allowed = ['buyer_id', 'item_id', 'item_name', 'qty', 'qty_info', 'unloaded', 'weight', 'price', 'wages', 'wages2', 'date', 'note', 'shipment_no', 'invoice_no'];
  const p: any = {};
  for (const k of allowed) if (k in req.body) p[k] = req.body[k];
  if (p.buyer_id !== undefined) {
    const b = db.prepare('SELECT * FROM buyers WHERE id=?').get(p.buyer_id) as any;
    if (!b) return bad(res, 'المشتري غير موجود');
    p.buyer_fee_rate = b.buyer_fee_rate; // رسوم المشتري الجديد
  }
  const keys = Object.keys(p);
  if (!keys.length) return bad(res, 'لا يوجد تعديل');
  db.prepare(`UPDATE sale_lines SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...p, id });
  const after = db.prepare('SELECT * FROM sale_lines WHERE id=?').get(id) as any;
  audit('sale_lines', id, 'update', before, p, uid(req));
  ok(res, { ...after, ...lineBreakdown(toSaleLine(after)) });
});
posting.put('/payments/:id', requireRole('accountant'), (req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM buyer_payments WHERE id=?').get(id);
  if (!before) return bad(res, 'غير موجود', 404);
  const p: any = {};
  for (const k of ['buyer_id', 'amount', 'date', 'note', 'method', 'ref_no']) if (k in req.body) p[k] = req.body[k];
  const keys = Object.keys(p);
  if (keys.length) db.prepare(`UPDATE buyer_payments SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...p, id });
  audit('buyer_payments', id, 'update', before, p, uid(req));
  ok(res, db.prepare('SELECT * FROM buyer_payments WHERE id=?').get(id));
});
posting.put('/payouts/:id', requireRole('accountant'), (req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM farmer_payouts WHERE id=?').get(id);
  if (!before) return bad(res, 'غير موجود', 404);
  const p: any = {};
  for (const k of ['farmer_id', 'amount', 'date', 'received_by', 'delivered_by', 'note']) if (k in req.body) p[k] = req.body[k];
  const keys = Object.keys(p);
  if (keys.length) db.prepare(`UPDATE farmer_payouts SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...p, id });
  audit('farmer_payouts', id, 'update', before, p, uid(req));
  ok(res, db.prepare('SELECT * FROM farmer_payouts WHERE id=?').get(id));
});

/** يوميات يوم كامل: كل الحركات مرتبة (مراجعة اليومية حسب التاريخ) */
posting.get('/daybook', (req, res) => {
  const date = String(req.query.date ?? todayStr());
  const sales = (db.prepare(`SELECT s.*, b.name buyer_name, f.name farmer_name, u.display_name user_name FROM sale_lines s
    LEFT JOIN buyers b ON b.id=s.buyer_id LEFT JOIN farmers f ON f.id=s.farmer_id LEFT JOIN users u ON u.id=s.created_by
    WHERE s.date=? ORDER BY s.id`).all(date) as any[]).map((l) => ({ ...l, ...lineBreakdown(toSaleLine(l)), porterage_rate_value: l.porterage }));
  const payments = db.prepare(`SELECT p.*, b.name buyer_name FROM buyer_payments p LEFT JOIN buyers b ON b.id=p.buyer_id WHERE p.date=? ORDER BY p.id`).all(date);
  const payouts = db.prepare(`SELECT p.*, f.name farmer_name FROM farmer_payouts p LEFT JOIN farmers f ON f.id=p.farmer_id WHERE p.date=? ORDER BY p.id`).all(date);
  ok(res, { date, closed: isClosed(date), sales, payments, payouts, settings: getSettings() });
});

/* ---------- لوحة التحكم ---------- */
const addDays = (d: string, n: number) => {
  const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};
posting.get('/reports/dashboard', (req, res) => {
  const date = String(req.query.date ?? todayStr());
  const from = addDays(date, -13);
  // مبيعات آخر 14 يوماً
  const byDay = new Map<string, number>();
  for (const l of db.prepare('SELECT * FROM sale_lines WHERE date BETWEEN ? AND ?').all(from, date) as any[])
    byDay.set(l.date, (byDay.get(l.date) ?? 0) + sumLines([toSaleLine(l)]).gross);
  const days = Array.from({ length: 14 }, (_, i) => { const d = addDays(from, i); return { date: d, gross: money(byDay.get(d) ?? 0) }; });
  // اليوم
  const todayLines = db.prepare('SELECT * FROM sale_lines WHERE date=?').all(date) as any[];
  const t = sumLines(todayLines.map(toSaleLine));
  const yesterday = days[12]?.gross ?? 0;
  const payments = (db.prepare('SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM buyer_payments WHERE date=?').get(date) as any);
  // فواتير اليوم
  const inv = new Map<string, any>();
  for (const l of db.prepare(`SELECT s.*, f.name farmer_name FROM sale_lines s LEFT JOIN farmers f ON f.id=s.farmer_id WHERE s.date=? AND s.invoice_no IS NOT NULL`).all(date) as any[]) {
    const k = l.invoice_no + '/' + l.farmer_id;
    const cur = inv.get(k) ?? { invoice_no: l.invoice_no, farmer_id: l.farmer_id, farmer_name: l.farmer_name, shipment_no: l.shipment_no, gross: 0, lines: 0 };
    cur.gross += sumLines([toSaleLine(l)]).gross; cur.lines++; inv.set(k, cur);
  }
  const invoices = [...inv.values()].map((r) => ({ ...r, gross: money(r.gross) })).sort((a, b) => b.invoice_no - a.invoice_no);
  // الأرصدة
  const debt = new Map<number, number>();
  for (const l of db.prepare('SELECT * FROM sale_lines').all() as any[]) debt.set(l.buyer_id, (debt.get(l.buyer_id) ?? 0) + lineBreakdown(toSaleLine(l)).buyerPrice);
  for (const p of db.prepare('SELECT buyer_id, SUM(amount) s FROM buyer_payments GROUP BY buyer_id').all() as any[]) debt.set(p.buyer_id, (debt.get(p.buyer_id) ?? 0) - nz(p.s));
  const lastPay = new Map((db.prepare('SELECT buyer_id, MAX(date) d FROM buyer_payments GROUP BY buyer_id').all() as any[]).map((r) => [r.buyer_id, r.d]));
  const buyers = new Map((db.prepare('SELECT id, name, is_internal FROM buyers').all() as any[]).map((b) => [b.id, b]));
  const owing = [...debt.entries()].filter(([id, v]) => v > 0.01 && !buyers.get(id)?.is_internal);
  const dayDiff = (d?: string) => (d ? Math.round((Date.parse(date) - Date.parse(d)) / 864e5) : null);
  const followUp = owing.map(([id, v]) => {
    const since = dayDiff(lastPay.get(id));
    const status = since === null || since > 7 ? 'late' : since > 3 ? 'watch' : 'ok';
    return { id, name: buyers.get(id)?.name ?? '', debt: money(v), last_payment: lastPay.get(id) ?? null, days_since: since, status };
  }).sort((a, b) => (a.status === b.status ? b.debt - a.debt : a.status === 'late' ? -1 : b.status === 'late' ? 1 : a.status === 'watch' ? -1 : 1));
  let farmerOwed = 0, farmersCount = 0;
  const net = new Map<number, number>();
  for (const l of db.prepare('SELECT * FROM sale_lines').all() as any[]) net.set(l.farmer_id, (net.get(l.farmer_id) ?? 0) + lineBreakdown(toSaleLine(l)).netToFarmer);
  for (const p of db.prepare('SELECT farmer_id, SUM(amount) s FROM farmer_payouts GROUP BY farmer_id').all() as any[]) net.set(p.farmer_id, (net.get(p.farmer_id) ?? 0) - nz(p.s));
  for (const v of net.values()) if (v > 0.01) { farmerOwed += v; farmersCount++; }
  ok(res, {
    date, closed: isClosed(date),
    lastClosing: db.prepare('SELECT date, closed_at FROM day_closings ORDER BY date DESC LIMIT 1').get() ?? null,
    today: { gross: t.gross, commission: t.commission, lines: todayLines.length, invoices: invoices.length, vsYesterday: yesterday ? money(((t.gross - yesterday) / yesterday) * 100) : null },
    payments: { count: payments.n, total: money(payments.s) },
    buyersDebt: { total: money(owing.reduce((s, [, v]) => s + v, 0)), late: followUp.filter((b) => b.status === 'late').length, count: owing.length },
    farmersOwed: { total: money(farmerOwed), count: farmersCount },
    days, invoices, followUp: followUp.slice(0, 8),
  });
});
