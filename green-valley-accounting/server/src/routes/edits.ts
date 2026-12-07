import { Router } from 'express';
import { db, audit } from '../db/index.js';
import { requireRole } from '../auth.js';
import { toSaleLine } from '../calc-line.js';
import { lineBreakdown } from '@gv/shared';
import { ok, bad, uid, todayStr } from './util.js';

/**
 * لوحة التعديلات (زي البرنامج القديم): بحث بأي نوع حركة حسب الفترة أو رقم الفاتورة أو المزارع أو المشتري،
 * وتعديل أو حذف أي سطر، وكل تعديل بينحفظ مع القيم القديمة واسم اللي عدّل.
 */
export const edits = Router();

interface TypeDef { table: string; label: string; select: string; fields: string[]; farmer?: string; buyer?: string; invoice?: string; order?: string }
const T: Record<string, TypeDef> = {
  sales: {
    table: 'sale_lines', label: 'البيع',
    select: `SELECT s.*, b.name buyer_name, f.name farmer_name FROM sale_lines s LEFT JOIN buyers b ON b.id=s.buyer_id LEFT JOIN farmers f ON f.id=s.farmer_id`,
    fields: ['buyer_id', 'item_name', 'qty', 'qty_info', 'unloaded', 'weight', 'price', 'wages', 'wages2', 'date', 'shipment_no', 'invoice_no', 'note'],
    farmer: 's.farmer_id', buyer: 's.buyer_id', invoice: 's.invoice_no', order: 's.date DESC, s.invoice_no, s.id',
  },
  payments: {
    table: 'buyer_payments', label: 'القبض',
    select: `SELECT p.*, b.name buyer_name FROM buyer_payments p LEFT JOIN buyers b ON b.id=p.buyer_id`,
    fields: ['buyer_id', 'amount', 'method', 'ref_no', 'date', 'note'], buyer: 'p.buyer_id', order: 'p.date DESC, p.id DESC',
  },
  payouts: {
    table: 'farmer_payouts', label: 'صرف المزارعين',
    select: `SELECT p.*, f.name farmer_name FROM farmer_payouts p LEFT JOIN farmers f ON f.id=p.farmer_id`,
    fields: ['farmer_id', 'amount', 'received_by', 'delivered_by', 'date', 'note'], farmer: 'p.farmer_id', order: 'p.date DESC, p.id DESC',
  },
  intake: {
    table: 'intake_lines', label: 'التثبيت',
    select: `SELECT i.*, sh.farmer_id, sh.shipment_no, f.name farmer_name FROM intake_lines i JOIN shipments sh ON sh.id=i.shipment_id LEFT JOIN farmers f ON f.id=sh.farmer_id`,
    fields: ['item_name', 'qty', 'date', 'car_no'], farmer: 'sh.farmer_id', order: 'i.date DESC, i.id DESC',
  },
  crates: {
    table: 'crate_returns', label: 'الخشب',
    select: `SELECT c.*, b.name buyer_name FROM crate_returns c LEFT JOIN buyers b ON b.id=c.buyer_id`,
    fields: ['buyer_id', 'item_name', 'qty', 'date', 'note'], buyer: 'c.buyer_id', order: 'c.date DESC, c.id DESC',
  },
  subsidies: {
    table: 'subsidies', label: 'الدعم والمسترد',
    select: `SELECT s.*, f.name farmer_name FROM subsidies s LEFT JOIN farmers f ON f.id=s.farmer_id`,
    fields: ['farmer_id', 'support', 'refund', 'date', 'voucher_no', 'support_receiver', 'refund_receiver', 'note'], farmer: 's.farmer_id', order: 's.date DESC, s.id DESC',
  },
  expenses: { table: 'expenses', label: 'المصاريف', select: `SELECT e.* FROM expenses e`, fields: ['name', 'amount', 'date', 'note'], order: 'e.date DESC, e.id DESC' },
  employees: {
    table: 'employee_entries', label: 'الموظفون',
    select: `SELECT e.*, m.name employee_name FROM employee_entries e LEFT JOIN employees m ON m.id=e.employee_id`,
    fields: ['employee_id', 'kind', 'amount', 'date', 'note'], order: 'e.date DESC, e.id DESC',
  },
  cash: { table: 'cash_entries', label: 'الصندوق', select: `SELECT c.* FROM cash_entries c`, fields: ['kind', 'amount', 'date', 'note'], order: 'c.date DESC, c.id DESC' },
  cheques: { table: 'cheques', label: 'الشيكات', select: `SELECT c.* FROM cheques c`, fields: ['number', 'amount', 'name', 'date', 'cash_date', 'note'], order: 'c.date DESC, c.id DESC' },
};
const alias = (d: TypeDef) => d.select.match(/FROM \w+ (\w+)/)![1];

edits.get('/edits/types', (_req, res) => ok(res, Object.entries(T).map(([id, d]) => ({ id, label: d.label, fields: d.fields }))));

edits.get('/edits/search', requireRole('accountant'), (req, res) => {
  const d = T[String(req.query.type ?? 'sales')];
  if (!d) return bad(res, 'نوع غير معروف');
  const a = alias(d);
  const where: string[] = []; const params: any[] = [];
  const from = String(req.query.from ?? ''), to = String(req.query.to ?? '');
  const inv = Number(req.query.invoice) || 0, farmer = Number(req.query.farmer_id) || 0, buyer = Number(req.query.buyer_id) || 0;
  if (inv && d.invoice) { where.push(`${d.invoice}=?`); params.push(inv); }
  if (farmer && d.farmer) { where.push(`${d.farmer}=?`); params.push(farmer); }
  if (buyer && d.buyer) { where.push(`${d.buyer}=?`); params.push(buyer); }
  if (!inv) { where.push(`${a}.date BETWEEN ? AND ?`); params.push(from || todayStr(), to || from || todayStr()); }
  const rows = db.prepare(`${d.select} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${d.order} LIMIT 2000`).all(...params) as any[];
  // آخر تعديل على كل سطر
  const ids = rows.map((r) => r.id);
  const last = new Map<number, any>();
  if (ids.length) for (const x of db.prepare(`SELECT a.row_id, a.at, u.display_name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
      WHERE a.table_name=? AND a.action IN ('update','transfer') AND a.row_id IN (${ids.map(() => '?').join(',')}) ORDER BY a.id`).all(d.table, ...ids) as any[]) last.set(x.row_id, x);
  const out = rows.map((r) => ({ ...r, ...(d.table === 'sale_lines' ? lineBreakdown(toSaleLine(r)) : {}), edited: last.get(r.id) ?? null }));
  ok(res, out);
});

edits.put('/edits/:type/:id', requireRole('accountant'), (req, res) => {
  const d = T[req.params.type]; if (!d) return bad(res, 'نوع غير معروف');
  const id = Number(req.params.id);
  const before = db.prepare(`SELECT * FROM ${d.table} WHERE id=?`).get(id) as any;
  if (!before) return bad(res, 'غير موجود', 404);
  const p: any = {};
  for (const k of d.fields) if (k in req.body) p[k] = req.body[k] === '' ? null : req.body[k];
  if (d.table === 'sale_lines' && p.buyer_id !== undefined && p.buyer_id !== before.buyer_id) {
    const b = db.prepare('SELECT buyer_fee_rate FROM buyers WHERE id=?').get(p.buyer_id) as any;
    if (!b) return bad(res, 'المشتري غير موجود');
    p.buyer_fee_rate = b.buyer_fee_rate;
  }
  const keys = Object.keys(p); if (!keys.length) return bad(res, 'لا يوجد تعديل');
  const changed = Object.fromEntries(keys.filter((k) => String(before[k] ?? '') !== String(p[k] ?? '')).map((k) => [k, p[k]]));
  if (!Object.keys(changed).length) return ok(res, before);
  db.prepare(`UPDATE ${d.table} SET ${Object.keys(changed).map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...changed, id });
  const old = Object.fromEntries(Object.keys(changed).map((k) => [k, before[k]]));
  audit(d.table, id, 'update', old, changed, uid(req));
  ok(res, db.prepare(`SELECT * FROM ${d.table} WHERE id=?`).get(id));
});

edits.delete('/edits/:type/:id', requireRole('accountant'), (req, res) => {
  const d = T[req.params.type]; if (!d) return bad(res, 'نوع غير معروف');
  const id = Number(req.params.id);
  const before = db.prepare(`SELECT * FROM ${d.table} WHERE id=?`).get(id);
  if (!before) return bad(res, 'غير موجود', 404);
  db.prepare(`DELETE FROM ${d.table} WHERE id=?`).run(id);
  audit(d.table, id, 'delete', before, null, uid(req));
  ok(res, { deleted: id });
});

/** سجل سطر واحد: كل تعديلاته مع القيم القديمة */
edits.get('/edits/history/:type/:id', requireRole('accountant'), (req, res) => {
  const d = T[req.params.type]; if (!d) return bad(res, 'نوع غير معروف');
  ok(res, db.prepare(`SELECT a.*, u.display_name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.table_name=? AND a.row_id=? ORDER BY a.id DESC`).all(d.table, Number(req.params.id)));
});

/** تحويل سطر بيع من مشترٍ لمشترٍ (تحويلات المشتري) */
edits.post('/edits/transfer', requireRole('accountant'), (req, res) => {
  const id = Number(req.body.sale_id), to = Number(req.body.to_buyer_id);
  const before = db.prepare('SELECT * FROM sale_lines WHERE id=?').get(id) as any;
  if (!before) return bad(res, 'السطر غير موجود', 404);
  const b = db.prepare('SELECT * FROM buyers WHERE id=?').get(to) as any;
  if (!b) return bad(res, 'المشتري غير موجود');
  if (before.buyer_id === to) return bad(res, 'نفس المشتري');
  db.prepare('UPDATE sale_lines SET buyer_id=?, buyer_fee_rate=? WHERE id=?').run(to, b.buyer_fee_rate, id);
  audit('sale_lines', id, 'transfer', { buyer_id: before.buyer_id, buyer_fee_rate: before.buyer_fee_rate }, { buyer_id: to, buyer_fee_rate: b.buyer_fee_rate }, uid(req));
  ok(res, { id, from: before.buyer_id, to });
});

/** كشف التحويلات بين المشترين */
edits.get('/edits/transfers', requireRole('accountant'), (req, res) => {
  const from = String(req.query.from ?? todayStr()), to = String(req.query.to ?? from);
  const rows = db.prepare(`SELECT a.*, u.display_name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
    WHERE a.table_name='sale_lines' AND a.action IN ('transfer','update') AND a.after_json LIKE '%"buyer_id"%' AND date(a.at) BETWEEN ? AND ? ORDER BY a.id DESC`).all(from, to) as any[];
  const name = db.prepare('SELECT name FROM buyers WHERE id=?');
  const line = db.prepare(`SELECT s.*, f.name farmer_name FROM sale_lines s LEFT JOIN farmers f ON f.id=s.farmer_id WHERE s.id=?`);
  ok(res, rows.map((r) => {
    const b = JSON.parse(r.before_json ?? '{}'), af = JSON.parse(r.after_json ?? '{}');
    const l = line.get(r.row_id) as any;
    return { id: r.id, at: r.at, user_name: r.user_name, sale_id: r.row_id, from_id: b.buyer_id, from_name: (name.get(b.buyer_id) as any)?.name, to_id: af.buyer_id, to_name: (name.get(af.buyer_id) as any)?.name,
      line: l ? { date: l.date, invoice_no: l.invoice_no, farmer_name: l.farmer_name, item_name: l.item_name, qty: l.qty || l.qty_info, weight: l.weight, price: l.price, ...lineBreakdown(toSaleLine(l)) } : null };
  }).filter((r) => r.from_id !== r.to_id));
});

/** الفواتير المتداخلة: نفس رقم الفاتورة لأكثر من مزارع أو شحنة */
edits.get('/edits/overlaps', requireRole('accountant'), (_req, res) => {
  const rows = db.prepare(`SELECT invoice_no, COUNT(DISTINCT farmer_id || '/' || shipment_no) n,
      GROUP_CONCAT(DISTINCT farmer_id || ':' || shipment_no) parts, MIN(date) first_date, MAX(date) last_date, COUNT(*) lines
    FROM sale_lines WHERE invoice_no IS NOT NULL GROUP BY invoice_no HAVING n > 1 ORDER BY invoice_no DESC`).all() as any[];
  const fname = db.prepare('SELECT name FROM farmers WHERE id=?');
  ok(res, rows.map((r) => ({ ...r, parts: String(r.parts).split(',').map((p) => { const [f, s] = p.split(':'); return { farmer_id: Number(f), shipment_no: Number(s), farmer_name: (fname.get(Number(f)) as any)?.name }; }) })));
});

/** محاولات التعديل: كلمات سر غلط، وطلبات انرفضت لعدم الصلاحية */
edits.get('/edits/attempts', requireRole('owner'), (req, res) => {
  const from = String(req.query.from ?? todayStr()), to = String(req.query.to ?? from);
  ok(res, db.prepare(`SELECT a.*, u.display_name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
    WHERE (a.action='denied' OR a.after_json LIKE '%wrong_password%' OR a.after_json LIKE '%login_failed%') AND date(a.at) BETWEEN ? AND ? ORDER BY a.id DESC LIMIT 1000`).all(from, to));
});
