import { Router } from 'express';
import { existsSync, mkdirSync } from 'node:fs';
import { db, audit, getSettings, listArchives, archiveFile, ARCHIVE_DIR, currentDbIsArchive } from '../db/index.js';
import { requireRole, verifyPassword } from '../auth.js';
import { toSaleLine } from '../calc-line.js';
import { buyerPrice, netToFarmer, money, nz } from '@gv/shared';
import { ok, bad, uid, todayStr } from './util.js';

/**
 * السنوات والتفريغ السنوي.
 * زي ما كانوا يعملوا بالبرنامج القديم: نسخة السنة كاملة بتنحفظ بالأرشيف (بتنفتح وبتتعدّل)،
 * والنسخة الحالية بتتفرّغ وبتبلش السنة الجديدة بالأرصدة المدوّرة والبيات.
 */
export const years = Router();

const currentLabel = () => {
  const s = getSettings();
  if (s.year_label) return String(s.year_label);
  const r = db.prepare('SELECT MIN(date) d FROM sale_lines').get() as any;
  return (r?.d ? String(r.d) : todayStr()).slice(0, 4);
};

years.get('/years', (_req, res) => {
  ok(res, { current: currentLabel(), archives: listArchives(), inArchive: currentDbIsArchive() });
});

/** معاينة التفريغ: شو رح ينتقل للسنة الجديدة */
function computeOpenings() {
  const buyers = new Map<number, number>();
  for (const l of db.prepare('SELECT * FROM sale_lines').all() as any[]) buyers.set(l.buyer_id, (buyers.get(l.buyer_id) ?? 0) + buyerPrice(toSaleLine(l)));
  for (const p of db.prepare('SELECT buyer_id, SUM(amount) a FROM buyer_payments GROUP BY buyer_id').all() as any[]) buyers.set(p.buyer_id, (buyers.get(p.buyer_id) ?? 0) - nz(p.a));

  const farmers = new Map<number, number>();
  for (const l of db.prepare('SELECT * FROM sale_lines').all() as any[]) farmers.set(l.farmer_id, (farmers.get(l.farmer_id) ?? 0) + netToFarmer(toSaleLine(l)));
  for (const p of db.prepare('SELECT farmer_id, SUM(amount) a FROM farmer_payouts GROUP BY farmer_id').all() as any[]) farmers.set(p.farmer_id, (farmers.get(p.farmer_id) ?? 0) - nz(p.a));

  const stock = db.prepare(`
    SELECT sh.farmer_id, sh.shipment_no, sh.car_no, sh.farm_id, il.item_name, MAX(il.item_id) item_id,
      SUM(il.qty) - COALESCE((SELECT SUM(s.qty + s.qty_info + s.unloaded) FROM sale_lines s
        WHERE s.farmer_id = sh.farmer_id AND s.shipment_no = sh.shipment_no AND s.item_name = il.item_name), 0) remaining
    FROM intake_lines il JOIN shipments sh ON sh.id = il.shipment_id
    GROUP BY sh.farmer_id, sh.shipment_no, il.item_name HAVING remaining > 0`).all() as any[];

  const subsidies = db.prepare(`SELECT farmer_id, farm_id, SUM(support) - SUM(refund) b FROM subsidies GROUP BY farmer_id, farm_id HAVING ABS(b) > 0.0005`).all() as any[];
  const taken = db.prepare(`SELECT s.buyer_id, SUM(s.qty + s.qty_info) q FROM sale_lines s JOIN items i ON i.name = s.item_name AND i.returnable = 1 GROUP BY s.buyer_id`).all() as any[];
  const back = new Map((db.prepare(`SELECT buyer_id, SUM(qty) q FROM crate_returns GROUP BY buyer_id`).all() as any[]).map((r) => [r.buyer_id, nz(r.q)]));
  const crates = taken.map((t) => ({ buyer_id: t.buyer_id, q: nz(t.q) - (back.get(t.buyer_id) ?? 0) })).filter((c) => c.q !== 0);
  for (const [b, q] of back) if (!taken.some((t) => t.buyer_id === b) && q) crates.push({ buyer_id: b, q: -q });
  const employees = db.prepare(`SELECT employee_id,
      SUM(CASE WHEN kind='salary' THEN amount ELSE 0 END) - SUM(CASE WHEN kind<>'salary' THEN amount ELSE 0 END) b
    FROM employee_entries GROUP BY employee_id HAVING ABS(b) > 0.0005`).all() as any[];
  const cash = db.prepare(`SELECT kind, SUM(amount) a FROM cash_entries WHERE kind IN ('capital','bank','cash','old_commission') GROUP BY kind HAVING ABS(a) > 0.0005`).all() as any[];
  const cheques = db.prepare(`SELECT * FROM cheques WHERE cash_date IS NULL OR cash_date = ''`).all() as any[];
  const maxInv = Math.max(nz((db.prepare('SELECT MAX(invoice_no) m FROM sale_lines').get() as any)?.m), nz(getSettings().invoice_base));

  const bList = [...buyers].map(([id, v]) => ({ id, v: money(v) })).filter((x) => Math.abs(x.v) >= 0.001);
  const fList = [...farmers].map(([id, v]) => ({ id, v: money(v) })).filter((x) => Math.abs(x.v) >= 0.001);
  return { bList, fList, stock, subsidies, crates, employees, cash, cheques, maxInv };
}

years.get('/years/preview', requireRole('owner'), (_req, res) => {
  if (currentDbIsArchive()) return bad(res, 'التفريغ بيصير على السنة الحالية بس، مش على الأرشيف');
  const o = computeOpenings();
  ok(res, {
    year: currentLabel(),
    exists: existsSync(archiveFile(currentLabel())),
    buyers: { count: o.bList.length, total: money(o.bList.reduce((s, x) => s + x.v, 0)) },
    farmers: { count: o.fList.length, total: money(o.fList.reduce((s, x) => s + x.v, 0)) },
    stock: { lines: o.stock.length, boxes: o.stock.reduce((s, x) => s + nz(x.remaining), 0) },
    subsidies: o.subsidies.length, crates: o.crates.length, employees: o.employees.length, cheques: o.cheques.length,
    lastInvoice: o.maxInv,
  });
});

years.post('/years/close', requireRole('owner'), (req, res) => {
  if (currentDbIsArchive()) return bad(res, 'التفريغ بيصير على السنة الحالية بس، مش على الأرشيف');
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(uid(req)) as any;
  if (!u || !verifyPassword(String(req.body.password ?? ''), u.password_hash)) {
    audit('years', null, 'update', null, { attempt: 'wrong_password', action: 'close_year' }, uid(req));
    return bad(res, 'كلمة السر غير صحيحة', 403);
  }
  const year = currentLabel();
  const openDate = String(req.body.opening_date || todayStr());
  const newLabel = String(req.body.new_label || (Number(year) + 1));
  if (existsSync(archiveFile(year))) return bad(res, `في أرشيف لسنة ${year} من قبل`);
  const o = computeOpenings();

  // 1) نسخة كاملة للأرشيف قبل أي حذف
  mkdirSync(ARCHIVE_DIR, { recursive: true });
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.exec(`VACUUM INTO '${archiveFile(year).replace(/'/g, "''")}'`);

  // 2) تفريغ الحركات وإدخال الأرصدة المدوّرة
  const note = `رصيد مدوّر من ${year}`;
  db.exec('BEGIN');
  try {
    for (const t of ['sale_lines', 'invoices', 'intake_lines', 'buyer_payments', 'farmer_payouts', 'subsidies', 'crate_returns',
      'cash_entries', 'expenses', 'employee_entries', 'day_closings', 'audit_log']) db.exec(`DELETE FROM ${t}`);
    db.exec(`DELETE FROM cheques WHERE NOT (cash_date IS NULL OR cash_date = '')`);
    db.exec('DELETE FROM shipments');

    const pay = db.prepare(`INSERT INTO buyer_payments (buyer_id, amount, method, date, note, created_by) VALUES (?, ?, 'opening', ?, ?, ?)`);
    for (const b of o.bList) pay.run(b.id, -b.v, openDate, note, uid(req));
    const out = db.prepare(`INSERT INTO farmer_payouts (farmer_id, amount, date, note, created_by) VALUES (?, ?, ?, ?, ?)`);
    for (const f of o.fList) out.run(f.id, -f.v, openDate, note, uid(req));
    const sh = db.prepare(`INSERT OR IGNORE INTO shipments (farmer_id, shipment_no, date, car_no, farm_id) VALUES (?, ?, ?, ?, ?)`);
    const shId = db.prepare('SELECT id FROM shipments WHERE farmer_id=? AND shipment_no=?');
    const il = db.prepare(`INSERT INTO intake_lines (shipment_id, item_id, item_name, qty, date, car_no) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const s of o.stock) {
      sh.run(s.farmer_id, s.shipment_no, openDate, s.car_no ?? null, s.farm_id ?? 0);
      const id = (shId.get(s.farmer_id, s.shipment_no) as any).id;
      il.run(id, s.item_id ?? null, s.item_name, s.remaining, openDate, s.car_no ?? null);
    }
    const sub = db.prepare(`INSERT INTO subsidies (farmer_id, farm_id, support, refund, date, note) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const s of o.subsidies) sub.run(s.farmer_id, s.farm_id ?? 0, s.b > 0 ? money(s.b) : 0, s.b < 0 ? money(-s.b) : 0, openDate, note);
    const cr = db.prepare(`INSERT INTO crate_returns (buyer_id, item_name, qty, date, note, created_by) VALUES (?, NULL, ?, ?, ?, ?)`);
    for (const c of o.crates) cr.run(c.buyer_id, -c.q, openDate, note, uid(req)); // سالب = عبوات لسا عليه
    const em = db.prepare(`INSERT INTO employee_entries (employee_id, kind, amount, date, note, created_by) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const e of o.employees) em.run(e.employee_id, e.b > 0 ? 'salary' : 'advance', money(Math.abs(e.b)), openDate, note, uid(req));
    const ca = db.prepare(`INSERT INTO cash_entries (kind, amount, date, note, created_by) VALUES (?, ?, ?, ?, ?)`);
    for (const c of o.cash) ca.run(c.kind, money(c.a), openDate, note, uid(req));
    db.prepare(`UPDATE settings SET invoice_base=?, year_label=? WHERE id=1`).run(o.maxInv, newLabel);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  audit('years', null, 'update', null, { action: 'close_year', year, newLabel, openDate, buyers: o.bList.length, farmers: o.fList.length, stock: o.stock.length }, uid(req));
  db.exec('VACUUM');
  ok(res, { archived: year, newYear: newLabel, buyers: o.bList.length, farmers: o.fList.length, stock: o.stock.length });
});
