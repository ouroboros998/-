import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { db, initSchema, getSettings } from './db/index.js';
import { toSaleLine } from './calc-line.js';
import { lineBreakdown, lineRaw, sumLines, buyerPrice, netToFarmer, money, nz } from '@gv/shared';

initSchema();

const app = express();
app.use(cors());
app.use(express.json());

const ok = <T>(res: express.Response, data: T) => res.json({ ok: true, data });
const bad = (res: express.Response, msg: string, code = 400) =>
  res.status(code).json({ ok: false, error: msg });

/* ---------- الإعدادات ---------- */
app.get('/api/settings', (_req, res) => ok(res, getSettings()));
app.put('/api/settings', (req, res) => {
  const keys = ['shop_title','business_type','market_place','phone1','phone2','office_phone','fax','tax_rate','porterage_rate','default_commission','default_buyer_fee','import_fee_rate'];
  const sets = keys.filter((k) => k in req.body);
  if (!sets.length) return bad(res, 'لا توجد حقول');
  const params = Object.fromEntries(sets.map((k) => [k, req.body[k]]));
  db.prepare(`UPDATE settings SET ${sets.map((k) => `${k}=@${k}`).join(',')}, updated_at=datetime('now') WHERE id=1`).run(params);
  ok(res, getSettings());
});

/* ---------- المزارعون ---------- */
const farmerSchema = z.object({
  id: z.number().int().optional(),
  name: z.string().min(1),
  phone: z.string().optional().nullable(),
  kind: z.enum(['local', 'import', 'farm']).default('local'),
  commission_rate: z.number().default(0.06),
  seller_fee_rate: z.number().default(0),
  porterage: z.number().default(1),
  farm_id: z.number().int().optional().nullable(),
  active: z.number().int().default(1),
});
app.get('/api/farmers', (req, res) => {
  const q = String(req.query.q ?? '');
  const rows = q
    ? db.prepare('SELECT * FROM farmers WHERE name LIKE ? OR id = ? ORDER BY name').all(`%${q}%`, Number(q) || -1)
    : db.prepare('SELECT * FROM farmers ORDER BY name').all();
  ok(res, rows);
});
app.post('/api/farmers', (req, res) => {
  const p = farmerSchema.parse(req.body);
  const nextId = p.id ?? ((db.prepare('SELECT MAX(id) m FROM farmers').get() as any).m ?? 0) + 1;
  db.prepare(`INSERT INTO farmers (id,name,phone,kind,commission_rate,seller_fee_rate,porterage,farm_id,active)
    VALUES (@id,@name,@phone,@kind,@commission_rate,@seller_fee_rate,@porterage,@farm_id,@active)`).run({ ...p, id: nextId, phone: p.phone ?? null, farm_id: p.farm_id ?? null });
  ok(res, db.prepare('SELECT * FROM farmers WHERE id=?').get(nextId));
});
app.put('/api/farmers/:id', (req, res) => {
  const p = farmerSchema.partial().parse(req.body);
  const keys = Object.keys(p);
  if (keys.length) db.prepare(`UPDATE farmers SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...p, id: Number(req.params.id) });
  ok(res, db.prepare('SELECT * FROM farmers WHERE id=?').get(Number(req.params.id)));
});

/* ---------- المشترون ---------- */
const buyerSchema = z.object({
  id: z.number().int().optional(),
  name: z.string().min(1),
  phone: z.string().optional().nullable(),
  buyer_fee_rate: z.number().default(0.02),
  classification: z.number().int().default(1),
  is_internal: z.number().int().default(0),
  credit_limit: z.number().optional().nullable(),
  active: z.number().int().default(1),
});
app.get('/api/buyers', (req, res) => {
  const q = String(req.query.q ?? '');
  const rows = q
    ? db.prepare('SELECT * FROM buyers WHERE name LIKE ? OR id = ? ORDER BY name').all(`%${q}%`, Number(q) || -1)
    : db.prepare('SELECT * FROM buyers ORDER BY name').all();
  ok(res, rows);
});
app.post('/api/buyers', (req, res) => {
  const p = buyerSchema.parse(req.body);
  const nextId = p.id ?? ((db.prepare('SELECT MAX(id) m FROM buyers').get() as any).m ?? 0) + 1;
  db.prepare(`INSERT INTO buyers (id,name,phone,buyer_fee_rate,classification,is_internal,credit_limit,active)
    VALUES (@id,@name,@phone,@buyer_fee_rate,@classification,@is_internal,@credit_limit,@active)`).run({ ...p, id: nextId, phone: p.phone ?? null, credit_limit: p.credit_limit ?? null });
  ok(res, db.prepare('SELECT * FROM buyers WHERE id=?').get(nextId));
});
app.put('/api/buyers/:id', (req, res) => {
  const p = buyerSchema.partial().parse(req.body);
  const keys = Object.keys(p);
  if (keys.length) db.prepare(`UPDATE buyers SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...p, id: Number(req.params.id) });
  ok(res, db.prepare('SELECT * FROM buyers WHERE id=?').get(Number(req.params.id)));
});

/* ---------- الأصناف والمزارع ---------- */
app.get('/api/items', (_req, res) => ok(res, db.prepare('SELECT * FROM items ORDER BY name').all()));
app.post('/api/items', (req, res) => {
  const name = String(req.body.name ?? '').trim();
  if (!name) return bad(res, 'الاسم مطلوب');
  const mode = req.body.default_mode === 'weight' ? 'weight' : 'piece';
  const info = db.prepare('INSERT OR IGNORE INTO items (name, default_mode) VALUES (?, ?)').run(name, mode);
  ok(res, db.prepare('SELECT * FROM items WHERE rowid=? OR name=?').get(info.lastInsertRowid, name));
});
app.get('/api/farms', (_req, res) => ok(res, db.prepare('SELECT * FROM farms ORDER BY id').all()));
app.post('/api/farms', (req, res) => {
  const name = String(req.body.name ?? '').trim();
  const info = db.prepare('INSERT INTO farms (name) VALUES (?)').run(name);
  ok(res, db.prepare('SELECT * FROM farms WHERE id=?').get(info.lastInsertRowid));
});

/* ---------- الشحنات والتثبيت ---------- */
app.post('/api/shipments', (req, res) => {
  const { farmer_id, shipment_no, date, car_no, farm_id } = req.body;
  const existing = db.prepare('SELECT * FROM shipments WHERE farmer_id=? AND shipment_no=?').get(farmer_id, shipment_no);
  if (existing) return ok(res, existing);
  const info = db.prepare(`INSERT INTO shipments (farmer_id,shipment_no,date,car_no,farm_id) VALUES (?,?,?,?,?)`)
    .run(farmer_id, shipment_no, date, car_no ?? null, farm_id ?? null);
  ok(res, db.prepare('SELECT * FROM shipments WHERE id=?').get(info.lastInsertRowid));
});
app.post('/api/intake', (req, res) => {
  const { shipment_id, item_name, item_id, qty, date, car_no } = req.body;
  const info = db.prepare(`INSERT INTO intake_lines (shipment_id,item_id,item_name,qty,date,car_no) VALUES (?,?,?,?,?,?)`)
    .run(shipment_id, item_id ?? null, item_name, qty, date, car_no ?? null);
  ok(res, db.prepare('SELECT * FROM intake_lines WHERE id=?').get(info.lastInsertRowid));
});

/* ---------- سطور البيع ---------- */
const saleSchema = z.object({
  invoice_no: z.number().int().optional().nullable(),
  farmer_id: z.number().int(),
  shipment_no: z.number().int().optional().nullable(),
  buyer_id: z.number().int(),
  farm_id: z.number().int().optional().nullable(),
  item_id: z.number().int().optional().nullable(),
  item_name: z.string().min(1),
  mode: z.enum(['piece', 'weight', 'import_piece', 'import_weight']).default('piece'),
  qty: z.number().default(0),
  qty_info: z.number().default(0),
  unloaded: z.number().default(0),
  weight: z.number().default(0),
  price: z.number().default(0),
  wages: z.number().default(0),
  wages2: z.number().default(0),
  date: z.string(),
  note: z.string().optional().nullable(),
});
app.post('/api/sales', (req, res) => {
  const p = saleSchema.parse(req.body);
  const s = getSettings();
  const farmer = db.prepare('SELECT * FROM farmers WHERE id=?').get(p.farmer_id) as any;
  const buyer = db.prepare('SELECT * FROM buyers WHERE id=?').get(p.buyer_id) as any;
  if (!farmer) return bad(res, 'المزارع غير موجود');
  if (!buyer) return bad(res, 'المشتري غير موجود');
  const isImport = p.mode === 'import_piece' || p.mode === 'import_weight';
  const row = {
    ...p,
    note: p.note ?? null,
    invoice_no: p.invoice_no ?? null,
    shipment_no: p.shipment_no ?? null,
    farm_id: p.farm_id ?? farmer.farm_id ?? 0,
    item_id: p.item_id ?? null,
    commission_rate: farmer.commission_rate,
    seller_fee_rate: farmer.seller_fee_rate,
    buyer_fee_rate: buyer.buyer_fee_rate,
    tax_rate: Number(s.tax_rate),
    porterage: farmer.porterage,
    porterage_rate: Number(s.porterage_rate),
    import_fee_rate: isImport ? Number(s.import_fee_rate) : 0,
  };
  const info = db.prepare(`INSERT INTO sale_lines
    (invoice_no,farmer_id,shipment_no,buyer_id,farm_id,item_id,item_name,mode,qty,qty_info,unloaded,weight,price,
     commission_rate,seller_fee_rate,buyer_fee_rate,tax_rate,porterage,porterage_rate,import_fee_rate,wages,wages2,date,note)
    VALUES (@invoice_no,@farmer_id,@shipment_no,@buyer_id,@farm_id,@item_id,@item_name,@mode,@qty,@qty_info,@unloaded,@weight,@price,
     @commission_rate,@seller_fee_rate,@buyer_fee_rate,@tax_rate,@porterage,@porterage_rate,@import_fee_rate,@wages,@wages2,@date,@note)`).run(row);
  const saved = db.prepare('SELECT * FROM sale_lines WHERE id=?').get(info.lastInsertRowid) as any;
  ok(res, { ...saved, breakdown: lineBreakdown(toSaleLine(saved)) });
});
app.get('/api/sales', (req, res) => {
  const date = req.query.date ? String(req.query.date) : null;
  const rows = (date
    ? db.prepare('SELECT * FROM sale_lines WHERE date=? ORDER BY id DESC').all(date)
    : db.prepare('SELECT * FROM sale_lines ORDER BY id DESC LIMIT 200').all()) as any[];
  ok(res, rows.map((r) => ({ ...r, breakdown: lineBreakdown(toSaleLine(r)) })));
});
app.delete('/api/sales/:id', (req, res) => {
  db.prepare('DELETE FROM sale_lines WHERE id=?').run(Number(req.params.id));
  ok(res, { deleted: true });
});

/* ---------- القبض والسحب ---------- */
app.post('/api/payments', (req, res) => {
  const { buyer_id, amount, method, ref_no, date, note } = req.body;
  const info = db.prepare(`INSERT INTO buyer_payments (buyer_id,amount,method,ref_no,date,note) VALUES (?,?,?,?,?,?)`)
    .run(buyer_id, amount, method ?? 'cash', ref_no ?? null, date, note ?? 'دفعة');
  ok(res, db.prepare('SELECT * FROM buyer_payments WHERE id=?').get(info.lastInsertRowid));
});
app.post('/api/payouts', (req, res) => {
  const { farmer_id, amount, received_by, delivered_by, date, note } = req.body;
  const info = db.prepare(`INSERT INTO farmer_payouts (farmer_id,amount,received_by,delivered_by,date,note) VALUES (?,?,?,?,?,?)`)
    .run(farmer_id, amount, received_by ?? null, delivered_by ?? null, date, note ?? null);
  ok(res, db.prepare('SELECT * FROM farmer_payouts WHERE id=?').get(info.lastInsertRowid));
});

/* ---------- التقارير ---------- */
// كشف حساب المشتري
app.get('/api/reports/buyer/:id', (req, res) => {
  const id = Number(req.params.id);
  const from = String(req.query.from ?? '0000-01-01');
  const to = String(req.query.to ?? '9999-12-31');
  const lines = db.prepare('SELECT * FROM sale_lines WHERE buyer_id=? AND date BETWEEN ? AND ? ORDER BY date, id').all(id, from, to) as any[];
  const pays = db.prepare('SELECT * FROM buyer_payments WHERE buyer_id=? AND date BETWEEN ? AND ? ORDER BY date, id').all(id, from, to) as any[];
  const totalPrice = lines.reduce((s, l) => s + buyerPrice(toSaleLine(l)), 0);
  const totalPaid = pays.reduce((s, p) => s + nz(p.amount), 0);
  ok(res, {
    buyer: db.prepare('SELECT * FROM buyers WHERE id=?').get(id),
    lines: lines.map((l) => ({ ...l, ...lineBreakdown(toSaleLine(l)) })),
    payments: pays,
    totalPrice: money(totalPrice),
    totalPaid: money(totalPaid),
    debt: money(totalPrice - totalPaid),
  });
});
// كشف حساب/استحقاق المزارع
app.get('/api/reports/farmer/:id', (req, res) => {
  const id = Number(req.params.id);
  const from = String(req.query.from ?? '0000-01-01');
  const to = String(req.query.to ?? '9999-12-31');
  const lines = db.prepare('SELECT * FROM sale_lines WHERE farmer_id=? AND date BETWEEN ? AND ? ORDER BY date, id').all(id, from, to) as any[];
  const payouts = db.prepare('SELECT * FROM farmer_payouts WHERE farmer_id=? AND date BETWEEN ? AND ? ORDER BY date, id').all(id, from, to) as any[];
  const totalNet = lines.reduce((s, l) => s + netToFarmer(toSaleLine(l)), 0);
  const totalOut = payouts.reduce((s, p) => s + nz(p.amount), 0);
  ok(res, {
    farmer: db.prepare('SELECT * FROM farmers WHERE id=?').get(id),
    lines: lines.map((l) => ({ ...l, ...lineBreakdown(toSaleLine(l)) })),
    payouts,
    totalNet: money(totalNet),
    totalOut: money(totalOut),
    entitlement: money(totalNet - totalOut),
  });
});
// كشف التحصيل: مديونية كل مشتري (حتى تاريخ اختياري)
app.get('/api/reports/collection', (req, res) => {
  const externalOnly = req.query.external === '1';
  const to = String(req.query.to ?? '9999-12-31');
  const sums = new Map<number, number>();
  for (const l of db.prepare('SELECT * FROM sale_lines WHERE date <= ?').all(to) as any[])
    sums.set(l.buyer_id, (sums.get(l.buyer_id) ?? 0) + buyerPrice(toSaleLine(l)));
  for (const p of db.prepare('SELECT buyer_id, SUM(amount) s FROM buyer_payments WHERE date <= ? GROUP BY buyer_id').all(to) as any[])
    sums.set(p.buyer_id, (sums.get(p.buyer_id) ?? 0) - nz(p.s));
  const rows = (db.prepare('SELECT * FROM buyers').all() as any[])
    .filter((b) => !externalOnly || !b.is_internal)
    .map((b) => ({ id: b.id, name: b.name, phone: b.phone, debt: money(sums.get(b.id) ?? 0) }))
    .filter((r) => Math.abs(r.debt) > 0.01)
    .sort((a, b) => b.debt - a.debt);
  ok(res, rows);
});
// استحقاقات كل المزارعين
app.get('/api/reports/entitlements', (req, res) => {
  const to = String(req.query.to ?? '9999-12-31');
  const sums = new Map<number, number>();
  for (const l of db.prepare('SELECT * FROM sale_lines WHERE date <= ?').all(to) as any[])
    sums.set(l.farmer_id, (sums.get(l.farmer_id) ?? 0) + netToFarmer(toSaleLine(l)));
  for (const p of db.prepare('SELECT farmer_id, SUM(amount) s FROM farmer_payouts WHERE date <= ? GROUP BY farmer_id').all(to) as any[])
    sums.set(p.farmer_id, (sums.get(p.farmer_id) ?? 0) - nz(p.s));
  const rows = (db.prepare('SELECT * FROM farmers').all() as any[])
    .map((f) => ({ id: f.id, name: f.name, phone: f.phone, entitlement: money(sums.get(f.id) ?? 0) }))
    .filter((r) => Math.abs(r.entitlement) > 0.01)
    .sort((a, b) => b.entitlement - a.entitlement);
  ok(res, rows);
});
// فاتورة المزارع: رقم الفاتورة التالي/الحالي لمزارع وشحنة
app.get('/api/invoices/resolve', (req, res) => {
  const farmerId = Number(req.query.farmer_id);
  const shipNo = Number(req.query.shipment_no);
  const existing = db.prepare('SELECT invoice_no FROM sale_lines WHERE farmer_id=? AND shipment_no=? AND invoice_no IS NOT NULL ORDER BY id DESC LIMIT 1').get(farmerId, shipNo) as any;
  if (existing) return ok(res, { invoice_no: existing.invoice_no, isNew: false });
  const max = (db.prepare('SELECT MAX(invoice_no) m FROM sale_lines').get() as any).m ?? 0;
  ok(res, { invoice_no: max + 1, isNew: true });
});
app.get('/api/reports/invoice/:farmerId/:invoiceNo', (req, res) => {
  const fid = Number(req.params.farmerId), inv = Number(req.params.invoiceNo);
  const raw = db.prepare(`SELECT s.*, b.name AS buyer_name FROM sale_lines s LEFT JOIN buyers b ON b.id=s.buyer_id
    WHERE s.farmer_id=? AND s.invoice_no=? ORDER BY s.id`).all(fid, inv) as any[];
  // المجاميع من السطور الخام قبل دمج قيم العرض (porterage في السطر = نسبة، وفي العرض = مبلغ)
  const t = {
    ...sumLines(raw.map(toSaleLine)),
    wages: money(raw.reduce((s, l) => s + nz(l.wages), 0)),
    wages2: money(raw.reduce((s, l) => s + nz(l.wages2), 0)),
    boxes: raw.reduce((s, l) => s + nz(l.qty) + nz(l.qty_info), 0),
  };
  const lines = raw.map((l) => ({ ...l, porterage_value: l.porterage, ...lineBreakdown(toSaleLine(l)) }));
  ok(res, { farmer: db.prepare('SELECT * FROM farmers WHERE id=?').get(fid), invoice_no: inv, date: lines[0]?.date ?? null, shipment_no: lines[0]?.shipment_no ?? null, lines, totals: t, settings: getSettings() });
});
// فواتير يوم أو مدة
app.get('/api/invoices', (req, res) => {
  const from = String(req.query.from ?? new Date().toISOString().slice(0, 10));
  const to = String(req.query.to ?? from);
  const lines = db.prepare(`SELECT s.*, f.name AS farmer_name FROM sale_lines s LEFT JOIN farmers f ON f.id=s.farmer_id
    WHERE s.date BETWEEN ? AND ? AND s.invoice_no IS NOT NULL`).all(from, to) as any[];
  const map = new Map<string, any>();
  for (const l of lines) {
    const k = l.invoice_no + '/' + l.farmer_id;
    const b = lineRaw(toSaleLine(l));
    const cur = map.get(k) ?? { invoice_no: l.invoice_no, farmer_id: l.farmer_id, farmer_name: l.farmer_name, shipment_no: l.shipment_no, date: l.date, lines: 0, gross: 0, net: 0 };
    cur.lines++; cur.gross += b.gross; cur.net += b.netToFarmer;
    map.set(k, cur);
  }
  ok(res, [...map.values()].map((r) => ({ ...r, gross: money(r.gross), net: money(r.net) })).sort((a, b) => b.invoice_no - a.invoice_no));
});
// القبض والسحب حسب التاريخ
app.get('/api/payments', (req, res) => {
  const date = String(req.query.date ?? new Date().toISOString().slice(0, 10));
  ok(res, db.prepare(`SELECT p.*, b.name AS buyer_name FROM buyer_payments p LEFT JOIN buyers b ON b.id=p.buyer_id WHERE p.date=? ORDER BY p.id DESC`).all(date));
});
app.delete('/api/payments/:id', (req, res) => { db.prepare('DELETE FROM buyer_payments WHERE id=?').run(Number(req.params.id)); ok(res, { deleted: true }); });
app.get('/api/payouts', (req, res) => {
  const date = String(req.query.date ?? new Date().toISOString().slice(0, 10));
  ok(res, db.prepare(`SELECT p.*, f.name AS farmer_name FROM farmer_payouts p LEFT JOIN farmers f ON f.id=p.farmer_id WHERE p.date=? ORDER BY p.id DESC`).all(date));
});
app.delete('/api/payouts/:id', (req, res) => { db.prepare('DELETE FROM farmer_payouts WHERE id=?').run(Number(req.params.id)); ok(res, { deleted: true }); });
// البضاعة المتبقية (التثبيت − المباع) لمزارع وشحنة
app.get('/api/stock', (req, res) => {
  const farmerId = Number(req.query.farmer_id), shipNo = Number(req.query.shipment_no);
  const ship = db.prepare('SELECT id FROM shipments WHERE farmer_id=? AND shipment_no=?').get(farmerId, shipNo) as any;
  const intake = ship ? db.prepare('SELECT item_name, SUM(qty) q FROM intake_lines WHERE shipment_id=? GROUP BY item_name').all(ship.id) as any[] : [];
  const sold = db.prepare('SELECT item_name, SUM(qty + qty_info) q FROM sale_lines WHERE farmer_id=? AND shipment_no=? GROUP BY item_name').all(farmerId, shipNo) as any[];
  const names = new Set([...intake.map((r) => r.item_name), ...sold.map((r) => r.item_name)]);
  ok(res, [...names].map((n) => {
    const i = nz(intake.find((r) => r.item_name === n)?.q), s = nz(sold.find((r) => r.item_name === n)?.q);
    return { item_name: n, intake: i, sold: s, remaining: i - s };
  }));
});
// ملخص اليوم
app.get('/api/reports/daily', (req, res) => {
  const date = String(req.query.date ?? new Date().toISOString().slice(0, 10));
  const lines = db.prepare('SELECT * FROM sale_lines WHERE date=?').all(date) as any[];
  const sum = sumLines(lines.map(toSaleLine));
  const payments = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM buyer_payments WHERE date=?').get(date) as any).s;
  const payouts = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM farmer_payouts WHERE date=?').get(date) as any).s;
  ok(res, {
    date,
    lineCount: lines.length,
    totalGross: sum.gross,
    totalCommission: sum.commission,
    payments: money(payments),
    payouts: money(payouts),
  });
});
// نتائج المدة
app.get('/api/reports/results', (req, res) => {
  const from = String(req.query.from ?? '0000-01-01');
  const to = String(req.query.to ?? '9999-12-31');
  const lines = db.prepare('SELECT * FROM sale_lines WHERE date BETWEEN ? AND ?').all(from, to) as any[];
  ok(res, { from, to, lineCount: lines.length, ...sumLines(lines.map(toSaleLine)) });
});

// الواجهة المبنية تُخدم من نفس المنفذ (تشغيل أوفلاين بمنفذ واحد)
const CLIENT_DIST = process.env.GV_CLIENT_DIST ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist');
if (existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(CLIENT_DIST, 'index.html')));
}

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.issues) return bad(res, 'بيانات غير صحيحة: ' + JSON.stringify(err.issues));
  console.error(err);
  bad(res, err?.message ?? 'خطأ داخلي', 500);
});

const PORT = Number(process.env.PORT ?? 4000);
// في برنامج سطح المكتب يستمع على هذا الجهاز فقط (127.0.0.1)؛ GV_HOST=0.0.0.0 لمشاركة الشبكة
const HOST = process.env.GV_HOST ?? '0.0.0.0';
/** يُحل بالمنفذ الفعلي عند جاهزية الخادم (يستخدمه برنامج سطح المكتب) */
export const ready: Promise<number> = new Promise((resolve, reject) => {
  const srv = app.listen(PORT, HOST, () => {
    const port = (srv.address() as any).port as number;
    console.log(`الخادم يعمل: http://localhost:${port}`);
    resolve(port);
  });
  srv.on('error', reject);
});
