import { Router } from 'express';
import { z } from 'zod';
import { db, getSettings, audit, UNLOAD_BUYER } from '../db/index.js';
import { requireRole } from '../auth.js';
import { toSaleLine } from '../calc-line.js';
import { lineBreakdown, lineRaw, sumLines, buyerPrice, netToFarmer, money, nz } from '@gv/shared';
import { ok, bad, uid, todayStr, range } from './util.js';
import { guardClosedDay } from './posting.js';

const bodyDate = guardClosedDay((req) => (req.body?.date ? String(req.body.date) : null));

/** العمل اليومي والتقارير الأساسية (بعد تسجيل الدخول) */
export const core = Router();

/* ---------- الإعدادات ---------- */
const SETTING_KEYS = ['shop_title','business_type','market_place','phone1','phone2','office_phone','fax','tax_rate','porterage_rate','default_commission','default_buyer_fee','import_fee_rate','paper_size','default_seller_fee','default_porterage','low_commission_rate','refund_rate','print_header','print_footer','external_buyer_fee'];
core.get('/settings', (_req, res) => ok(res, getSettings()));
core.put('/settings', requireRole('owner'), (req, res) => {
  const sets = SETTING_KEYS.filter((k) => k in req.body);
  if (!sets.length) return bad(res, 'لا توجد حقول');
  const before = getSettings();
  const params = Object.fromEntries(sets.map((k) => [k, req.body[k]]));
  db.prepare(`UPDATE settings SET ${sets.map((k) => `${k}=@${k}`).join(',')}, updated_at=datetime('now') WHERE id=1`).run(params);
  audit('settings', 1, 'update', before, params, uid(req));
  ok(res, getSettings());
});

/* ---------- المزارعون والمشترون ---------- */
const farmerSchema = z.object({
  id: z.number().int().optional(),
  name: z.string().trim().min(1),
  phone: z.string().optional().nullable(),
  kind: z.enum(['local', 'import', 'farm']).default('local'),
  commission_rate: z.number().optional(),
  seller_fee_rate: z.number().default(0),
  porterage: z.number().default(1),
  farm_id: z.number().int().optional().nullable(),
  active: z.number().int().default(1),
});
const buyerSchema = z.object({
  id: z.number().int().optional(),
  name: z.string().trim().min(1),
  phone: z.string().optional().nullable(),
  buyer_fee_rate: z.number().optional(),
  classification: z.number().int().default(1),
  is_internal: z.number().int().default(0),
  credit_limit: z.number().optional().nullable(),
  active: z.number().int().default(1),
});

function partyRoutes(table: 'farmers' | 'buyers') {
  const schema = table === 'farmers' ? farmerSchema : buyerSchema;
  core.get('/' + table, (req, res) => {
    const q = String(req.query.q ?? '');
    const rows = q
      ? db.prepare(`SELECT * FROM ${table} WHERE name LIKE ? OR id = ? ORDER BY name`).all(`%${q}%`, Number(q) || -1)
      : db.prepare(`SELECT * FROM ${table} ORDER BY name`).all();
    ok(res, rows);
  });
  core.get(`/${table}/next-id`, (_req, res) => {
    ok(res, { id: ((db.prepare(`SELECT MAX(id) m FROM ${table} WHERE id <> ?`).get(UNLOAD_BUYER) as any).m ?? 0) + 1 });
  });
  // الإضافة متاحة لمدخل البيانات بالنسب الافتراضية؛ تعديل النسب للمحاسب فما فوق
  core.post('/' + table, (req, res) => {
    const p: any = schema.parse(req.body);
    const s = getSettings();
    if (table === 'farmers') {
      p.commission_rate = req.user!.role === 'entry' || p.commission_rate === undefined ? s.default_commission : p.commission_rate;
      if (req.user!.role === 'entry' || p.seller_fee_rate === undefined) p.seller_fee_rate = s.default_seller_fee ?? 0;
      if (req.user!.role === 'entry' || p.porterage === undefined) p.porterage = s.default_porterage ?? 1;
    }
    else p.buyer_fee_rate = req.user!.role === 'entry' || p.buyer_fee_rate === undefined ? s.default_buyer_fee : p.buyer_fee_rate;
    if (p.id !== undefined && db.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(p.id)) return bad(res, 'هذا الرقم مستخدم');
    // الرقم التالي يتجاهل المشتري الخاص 9999 (التفريغ)
    const id = p.id ?? ((db.prepare(`SELECT MAX(id) m FROM ${table} WHERE id <> ?`).get(UNLOAD_BUYER) as any).m ?? 0) + 1;
    const row = { ...p, id, phone: p.phone ?? null };
    if (table === 'farmers') {
      row.farm_id = p.farm_id ?? null;
      db.prepare(`INSERT INTO farmers (id,name,phone,kind,commission_rate,seller_fee_rate,porterage,farm_id,active)
        VALUES (@id,@name,@phone,@kind,@commission_rate,@seller_fee_rate,@porterage,@farm_id,@active)`).run(row);
    } else {
      row.credit_limit = p.credit_limit ?? null;
      db.prepare(`INSERT INTO buyers (id,name,phone,buyer_fee_rate,classification,is_internal,credit_limit,active)
        VALUES (@id,@name,@phone,@buyer_fee_rate,@classification,@is_internal,@credit_limit,@active)`).run(row);
    }
    audit(table, id, 'insert', null, row, uid(req));
    ok(res, db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id));
  });
  core.put(`/${table}/:id`, requireRole('accountant'), (req, res) => {
    const id = Number(req.params.id);
    const p: any = (schema as any).partial().parse(req.body);
    delete p.id;
    const keys = Object.keys(p);
    const before = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (!before) return bad(res, 'غير موجود', 404);
    if (keys.length) db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...p, id });
    audit(table, id, 'update', before, p, uid(req));
    ok(res, db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id));
  });
}
partyRoutes('farmers');
partyRoutes('buyers');

/* ---------- الأصناف والمزارع ---------- */
core.get('/items', (_req, res) => ok(res, db.prepare('SELECT * FROM items ORDER BY name').all()));
core.post('/items', (req, res) => {
  const name = String(req.body.name ?? '').trim();
  if (!name) return bad(res, 'الاسم مطلوب');
  const mode = req.body.default_mode === 'weight' ? 'weight' : 'piece';
  db.prepare('INSERT OR IGNORE INTO items (name, default_mode, returnable) VALUES (?, ?, ?)').run(name, mode, req.body.returnable ? 1 : 0);
  ok(res, db.prepare('SELECT * FROM items WHERE name=?').get(name));
});
core.put('/items/:id', requireRole('accountant'), (req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM items WHERE id=?').get(id);
  if (!before) return bad(res, 'غير موجود', 404);
  const p: any = {};
  if ('name' in req.body) p.name = String(req.body.name).trim();
  if ('returnable' in req.body) p.returnable = req.body.returnable ? 1 : 0;
  if ('default_mode' in req.body) p.default_mode = req.body.default_mode === 'weight' ? 'weight' : 'piece';
  if ('active' in req.body) p.active = req.body.active ? 1 : 0;
  if ('municipal_rate' in req.body) p.municipal_rate = Number(req.body.municipal_rate) || 0;
  const keys = Object.keys(p);
  if (keys.length) db.prepare(`UPDATE items SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...p, id });
  audit('items', id, 'update', before, p, uid(req));
  ok(res, db.prepare('SELECT * FROM items WHERE id=?').get(id));
});
core.get('/farms', (_req, res) => ok(res, db.prepare('SELECT * FROM farms ORDER BY id').all()));
core.post('/farms', requireRole('accountant'), (req, res) => {
  const name = String(req.body.name ?? '').trim();
  if (!name) return bad(res, 'الاسم مطلوب');
  const info = db.prepare('INSERT INTO farms (name) VALUES (?)').run(name);
  ok(res, db.prepare('SELECT * FROM farms WHERE id=?').get(info.lastInsertRowid));
});

/* ---------- الشحنات والتثبيت ---------- */
core.post('/shipments', (req, res) => {
  const { farmer_id, shipment_no, date, car_no, farm_id } = req.body;
  const existing = db.prepare('SELECT * FROM shipments WHERE farmer_id=? AND shipment_no=?').get(farmer_id, shipment_no);
  if (existing) return ok(res, existing);
  const info = db.prepare(`INSERT INTO shipments (farmer_id,shipment_no,date,car_no,farm_id) VALUES (?,?,?,?,?)`)
    .run(farmer_id, shipment_no, date, car_no ?? null, farm_id ?? null);
  ok(res, db.prepare('SELECT * FROM shipments WHERE id=?').get(info.lastInsertRowid));
});
core.post('/intake', bodyDate, (req, res) => {
  const { shipment_id, item_name, item_id, qty, date, car_no } = req.body;
  const info = db.prepare(`INSERT INTO intake_lines (shipment_id,item_id,item_name,qty,date,car_no) VALUES (?,?,?,?,?,?)`)
    .run(shipment_id, item_id ?? null, item_name, qty, date, car_no ?? null);
  const row = db.prepare('SELECT * FROM intake_lines WHERE id=?').get(info.lastInsertRowid);
  audit('intake_lines', Number(info.lastInsertRowid), 'insert', null, row, uid(req));
  ok(res, row);
});
/**
 * رقم الشحنة التلقائي: إن كان للمزارع شحنة اليوم (تثبيت أو بيع) نكمل عليها،
 * وإلا فالشحنة التالية. يُغيَّر يدوياً فقط لإدخال بضاعة بائتة على شحنة سابقة.
 */
core.get('/shipments/next', (req, res) => {
  const farmerId = Number(req.query.farmer_id);
  const date = String(req.query.date ?? todayStr());
  const todayShip = db.prepare(`SELECT MAX(n) n FROM (
      SELECT shipment_no n FROM shipments WHERE farmer_id=? AND date=?
      UNION ALL SELECT shipment_no FROM sale_lines WHERE farmer_id=? AND date=? AND shipment_no IS NOT NULL)`).get(farmerId, date, farmerId, date) as any;
  if (todayShip?.n) return ok(res, { shipment_no: todayShip.n, continuing: true });
  const last = db.prepare(`SELECT MAX(n) n FROM (
      SELECT shipment_no n FROM shipments WHERE farmer_id=?
      UNION ALL SELECT shipment_no FROM sale_lines WHERE farmer_id=? AND shipment_no IS NOT NULL)`).get(farmerId, farmerId) as any;
  ok(res, { shipment_no: (last?.n ?? 0) + 1, continuing: false, last: last?.n ?? null });
});
/**
 * بضاعة الشحنة: المثبّت والمباع والباقي لكل صنف،
 * و«بيات» = ما بقي منه من الأيام السابقة على نفس الشحنة.
 */
core.get('/stock', (req, res) => {
  const farmerId = Number(req.query.farmer_id), shipNo = Number(req.query.shipment_no);
  const date = String(req.query.date ?? todayStr());
  const ship = db.prepare('SELECT id FROM shipments WHERE farmer_id=? AND shipment_no=?').get(farmerId, shipNo) as any;
  const intake = ship ? db.prepare(`SELECT item_name, SUM(qty) q, SUM(CASE WHEN date < ? THEN qty ELSE 0 END) qb FROM intake_lines WHERE shipment_id=? GROUP BY item_name`).all(date, ship.id) as any[] : [];
  const sold = db.prepare(`SELECT item_name, SUM(qty + qty_info + unloaded) q, SUM(CASE WHEN date < ? THEN qty + qty_info + unloaded ELSE 0 END) qb
    FROM sale_lines WHERE farmer_id=? AND shipment_no=? GROUP BY item_name`).all(date, farmerId, shipNo) as any[];
  const names = new Set([...intake.map((r) => r.item_name), ...sold.map((r) => r.item_name)]);
  ok(res, [...names].map((n) => {
    const i = intake.find((r) => r.item_name === n), s = sold.find((r) => r.item_name === n);
    const carried = nz(i?.qb) - nz(s?.qb);
    return { item_name: n, intake: nz(i?.q), sold: nz(s?.q), remaining: nz(i?.q) - nz(s?.q), carried: carried > 0 ? carried : 0 };
  }));
});
/** رصيد سريع لمشترٍ أو مزارع (لشاشة الإدخال) */
core.get('/balance/:kind/:id', (req, res) => {
  const id = Number(req.params.id);
  if (req.params.kind === 'buyer') {
    const lines = db.prepare('SELECT * FROM sale_lines WHERE buyer_id=?').all(id) as any[];
    const paid = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM buyer_payments WHERE buyer_id=?').get(id) as any).s;
    return ok(res, { balance: money(lines.reduce((s, l) => s + buyerPrice(toSaleLine(l)), 0) - nz(paid)) });
  }
  const lines = db.prepare('SELECT * FROM sale_lines WHERE farmer_id=?').all(id) as any[];
  const out = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM farmer_payouts WHERE farmer_id=?').get(id) as any).s;
  ok(res, { balance: money(lines.reduce((s, l) => s + netToFarmer(toSaleLine(l)), 0) - nz(out)) });
});
/**
 * الأجور والمتفرقة تُسجَّل مرة واحدة للفاتورة (على أول سطر).
 * تعديلها بعد ذلك للمحاسب فما فوق، ويُسجَّل في سجل التعديلات.
 */
core.put('/invoices/:farmerId/:invoiceNo/charges', requireRole('accountant'), (req, res) => {
  const fid = Number(req.params.farmerId), inv = Number(req.params.invoiceNo);
  const rows = db.prepare('SELECT * FROM sale_lines WHERE farmer_id=? AND invoice_no=? ORDER BY id').all(fid, inv) as any[];
  if (!rows.length) return bad(res, 'الفاتورة غير موجودة', 404);
  const wages = Number(req.body.wages) || 0, wages2 = Number(req.body.wages2) || 0;
  const before = { wages: rows.reduce((s, r) => s + nz(r.wages), 0), wages2: rows.reduce((s, r) => s + nz(r.wages2), 0) };
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE sale_lines SET wages=0, wages2=0 WHERE farmer_id=? AND invoice_no=?').run(fid, inv);
    db.prepare('UPDATE sale_lines SET wages=?, wages2=? WHERE id=?').run(wages, wages2, rows[0].id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit('sale_lines', rows[0].id, 'update', before, { wages, wages2, invoice_no: inv }, uid(req));
  ok(res, { wages, wages2 });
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
core.post('/sales', bodyDate, (req, res) => {
  const p = saleSchema.parse(req.body);
  const s = getSettings();
  const farmer = db.prepare('SELECT * FROM farmers WHERE id=?').get(p.farmer_id) as any;
  const buyer = db.prepare('SELECT * FROM buyers WHERE id=?').get(p.buyer_id) as any;
  if (!farmer) return bad(res, 'المزارع غير موجود');
  if (!buyer) return bad(res, 'المشتري غير موجود');
  if (p.buyer_id === UNLOAD_BUYER) {
    // تفريغ: العدد في خانة التفريغ فقط، بلا سعر ولا وزن، فلا يدخل في أي حساب مالي
    const n = p.unloaded || p.qty || p.qty_info;
    if (!n) return bad(res, 'أدخل عدد الصناديق المفرّغة');
    Object.assign(p, { unloaded: n, qty: 0, qty_info: 0, weight: 0, price: 0, wages: 0, wages2: 0, mode: 'piece' });
  } else if (!p.price) return bad(res, 'أدخل السعر');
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
    created_by: uid(req),
  };
  const info = db.prepare(`INSERT INTO sale_lines
    (invoice_no,farmer_id,shipment_no,buyer_id,farm_id,item_id,item_name,mode,qty,qty_info,unloaded,weight,price,
     commission_rate,seller_fee_rate,buyer_fee_rate,tax_rate,porterage,porterage_rate,import_fee_rate,wages,wages2,date,note,created_by)
    VALUES (@invoice_no,@farmer_id,@shipment_no,@buyer_id,@farm_id,@item_id,@item_name,@mode,@qty,@qty_info,@unloaded,@weight,@price,
     @commission_rate,@seller_fee_rate,@buyer_fee_rate,@tax_rate,@porterage,@porterage_rate,@import_fee_rate,@wages,@wages2,@date,@note,@created_by)`).run(row);
  const saved = db.prepare('SELECT * FROM sale_lines WHERE id=?').get(info.lastInsertRowid) as any;
  ok(res, { ...saved, breakdown: lineBreakdown(toSaleLine(saved)) });
});
core.get('/sales', (req, res) => {
  const date = req.query.date ? String(req.query.date) : null;
  const rows = (date
    ? db.prepare('SELECT * FROM sale_lines WHERE date=? ORDER BY id DESC').all(date)
    : db.prepare('SELECT * FROM sale_lines ORDER BY id DESC LIMIT 200').all()) as any[];
  ok(res, rows.map((r) => ({ ...r, breakdown: lineBreakdown(toSaleLine(r)) })));
});

/** حذف مع تسجيل ما حُذف ومن حذفه (للمحاسب فما فوق) */
function deletable(path: string, table: string) {
  core.delete(`/${path}/:id`, requireRole('accountant'), (req, res) => {
    const id = Number(req.params.id);
    const before = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (!before) return bad(res, 'غير موجود', 404);
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    audit(table, id, 'delete', before, null, uid(req));
    ok(res, { deleted: true });
  });
}
deletable('sales', 'sale_lines');
deletable('payments', 'buyer_payments');
deletable('payouts', 'farmer_payouts');
deletable('intake', 'intake_lines');

/* ---------- القبض والسحب ---------- */
core.post('/payments', bodyDate, (req, res) => {
  const { buyer_id, amount, method, ref_no, date, note } = req.body;
  if (!Number(amount)) return bad(res, 'المبلغ مطلوب');
  const info = db.prepare(`INSERT INTO buyer_payments (buyer_id,amount,method,ref_no,date,note,created_by) VALUES (?,?,?,?,?,?,?)`)
    .run(buyer_id, amount, method ?? 'cash', ref_no ?? null, date, note ?? 'دفعة', uid(req));
  ok(res, db.prepare('SELECT * FROM buyer_payments WHERE id=?').get(info.lastInsertRowid));
});
core.get('/payments', (req, res) => {
  const date = String(req.query.date ?? todayStr());
  ok(res, db.prepare(`SELECT p.*, b.name AS buyer_name FROM buyer_payments p LEFT JOIN buyers b ON b.id=p.buyer_id WHERE p.date=? ORDER BY p.id DESC`).all(date));
});
core.post('/payouts', bodyDate, (req, res) => {
  const { farmer_id, amount, received_by, delivered_by, date, note } = req.body;
  if (!Number(amount)) return bad(res, 'المبلغ مطلوب');
  const info = db.prepare(`INSERT INTO farmer_payouts (farmer_id,amount,received_by,delivered_by,date,note,created_by) VALUES (?,?,?,?,?,?,?)`)
    .run(farmer_id, amount, received_by ?? null, delivered_by ?? null, date, note ?? null, uid(req));
  ok(res, db.prepare('SELECT * FROM farmer_payouts WHERE id=?').get(info.lastInsertRowid));
});
core.get('/payouts', (req, res) => {
  const date = String(req.query.date ?? todayStr());
  ok(res, db.prepare(`SELECT p.*, f.name AS farmer_name FROM farmer_payouts p LEFT JOIN farmers f ON f.id=p.farmer_id WHERE p.date=? ORDER BY p.id DESC`).all(date));
});

/* ---------- الفواتير ---------- */
core.get('/invoices/resolve', (req, res) => {
  const farmerId = Number(req.query.farmer_id);
  const shipNo = Number(req.query.shipment_no);
  const existing = db.prepare('SELECT invoice_no FROM sale_lines WHERE farmer_id=? AND shipment_no=? AND invoice_no IS NOT NULL ORDER BY id DESC LIMIT 1').get(farmerId, shipNo) as any;
  if (existing) return ok(res, { invoice_no: existing.invoice_no, isNew: false });
  const max = Math.max((db.prepare('SELECT MAX(invoice_no) m FROM sale_lines').get() as any).m ?? 0, Number(getSettings().invoice_base) || 0);
  ok(res, { invoice_no: max + 1, isNew: true });
});
/** التنقل بين الفواتير: فقط فواتير اليوم المدخلة قبل الترحيل */
core.get('/invoices/nav', (req, res) => {
  const no = Number(req.query.invoice_no) || 0;
  const dir = String(req.query.dir ?? 'exact');
  const date = String(req.query.date ?? todayStr());
  if (db.prepare('SELECT 1 FROM day_closings WHERE date=?').get(date))
    return bad(res, `يوم ${date} مرحّل. الفواتير المرحّلة تُراجع وتُعدّل من لوحة التعديلات.`, 403);
  const base = 'SELECT invoice_no, farmer_id, shipment_no, date FROM sale_lines WHERE date = ? AND invoice_no';
  const q = dir === 'prev' ? `${base} < ? ORDER BY invoice_no DESC, id LIMIT 1`
    : dir === 'next' ? `${base} > ? ORDER BY invoice_no ASC, id LIMIT 1`
    : `${base} = ? ORDER BY id LIMIT 1`;
  const r = db.prepare(q).get(date, no) as any;
  if (!r) return bad(res, dir === 'exact' ? `الفاتورة ${no} ليست من فواتير اليوم. الفواتير القديمة من لوحة التعديلات.` : dir === 'prev' ? 'هذه أول فاتورة اليوم' : 'هذه آخر فاتورة اليوم', 404);
  ok(res, { ...r, farmer: db.prepare('SELECT * FROM farmers WHERE id=?').get(r.farmer_id) });
});
core.get('/reports/invoice/:farmerId/:invoiceNo', (req, res) => {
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
  const lines = raw.map((l) => ({ ...l, ...lineBreakdown(toSaleLine(l)) }));
  ok(res, { farmer: db.prepare('SELECT * FROM farmers WHERE id=?').get(fid), invoice_no: inv, date: lines[0]?.date ?? null, shipment_no: lines[0]?.shipment_no ?? null, lines, totals: t, settings: getSettings() });
});
core.get('/invoices', (req, res) => {
  const from = String(req.query.from ?? todayStr());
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

/* ---------- الكشوف ---------- */
core.get('/reports/buyer/:id', (req, res) => {
  const id = Number(req.params.id);
  const { from, to } = range(req);
  const lines = db.prepare('SELECT * FROM sale_lines WHERE buyer_id=? AND date BETWEEN ? AND ? ORDER BY date, id').all(id, from, to) as any[];
  const pays = db.prepare('SELECT * FROM buyer_payments WHERE buyer_id=? AND date BETWEEN ? AND ? ORDER BY date, id').all(id, from, to) as any[];
  // الرصيد قبل بداية المدة (مدوّر)
  const prevLines = db.prepare('SELECT * FROM sale_lines WHERE buyer_id=? AND date < ?').all(id, from) as any[];
  const prevPaid = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM buyer_payments WHERE buyer_id=? AND date < ?').get(id, from) as any).s;
  const opening = money(prevLines.reduce((s, l) => s + buyerPrice(toSaleLine(l)), 0) - nz(prevPaid));
  const totalPrice = lines.reduce((s, l) => s + buyerPrice(toSaleLine(l)), 0);
  const totalPaid = pays.reduce((s, p) => s + nz(p.amount), 0);
  ok(res, {
    buyer: db.prepare('SELECT * FROM buyers WHERE id=?').get(id),
    lines: lines.map((l) => ({ ...l, ...lineBreakdown(toSaleLine(l)) })),
    payments: pays,
    opening,
    totalPrice: money(totalPrice),
    totalPaid: money(totalPaid),
    debt: money(opening + totalPrice - totalPaid),
  });
});
core.get('/reports/farmer/:id', (req, res) => {
  const id = Number(req.params.id);
  const { from, to } = range(req);
  const lines = db.prepare('SELECT * FROM sale_lines WHERE farmer_id=? AND date BETWEEN ? AND ? ORDER BY date, id').all(id, from, to) as any[];
  const payouts = db.prepare('SELECT * FROM farmer_payouts WHERE farmer_id=? AND date BETWEEN ? AND ? ORDER BY date, id').all(id, from, to) as any[];
  const prevLines = db.prepare('SELECT * FROM sale_lines WHERE farmer_id=? AND date < ?').all(id, from) as any[];
  const prevOut = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM farmer_payouts WHERE farmer_id=? AND date < ?').get(id, from) as any).s;
  const opening = money(prevLines.reduce((s, l) => s + netToFarmer(toSaleLine(l)), 0) - nz(prevOut));
  const totalNet = lines.reduce((s, l) => s + netToFarmer(toSaleLine(l)), 0);
  const totalOut = payouts.reduce((s, p) => s + nz(p.amount), 0);
  ok(res, {
    farmer: db.prepare('SELECT * FROM farmers WHERE id=?').get(id),
    lines: lines.map((l) => ({ ...l, ...lineBreakdown(toSaleLine(l)) })),
    payouts,
    opening,
    totalNet: money(totalNet),
    totalOut: money(totalOut),
    entitlement: money(opening + totalNet - totalOut),
  });
});
core.get('/reports/collection', (req, res) => {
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
core.get('/reports/entitlements', (req, res) => {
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
core.get('/reports/daily', (req, res) => {
  const date = String(req.query.date ?? todayStr());
  const lines = db.prepare('SELECT * FROM sale_lines WHERE date=?').all(date) as any[];
  const sum = sumLines(lines.map(toSaleLine));
  const payments = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM buyer_payments WHERE date=?').get(date) as any).s;
  const payouts = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM farmer_payouts WHERE date=?').get(date) as any).s;
  ok(res, { date, lineCount: lines.length, totalGross: sum.gross, totalCommission: sum.commission, payments: money(payments), payouts: money(payouts) });
});
// النتائج تكشف دخل المحل: للمحاسب فما فوق
core.get('/reports/results', requireRole('accountant'), (req, res) => {
  const { from, to } = range(req);
  const lines = db.prepare('SELECT * FROM sale_lines WHERE date BETWEEN ? AND ?').all(from, to) as any[];
  const expenses = (db.prepare('SELECT COALESCE(SUM(amount),0) s FROM expenses WHERE date BETWEEN ? AND ?').get(from, to) as any).s;
  const taxPaid = (db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM cash_entries WHERE kind='tax_paid' AND date BETWEEN ? AND ?`).get(from, to) as any).s;
  const feesPaid = (db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM cash_entries WHERE kind='fees_paid' AND date BETWEEN ? AND ?`).get(from, to) as any).s;
  ok(res, { from, to, lineCount: lines.length, ...sumLines(lines.map(toSaleLine)), expenses: money(expenses), taxPaid: money(taxPaid), feesPaid: money(feesPaid) });
});
