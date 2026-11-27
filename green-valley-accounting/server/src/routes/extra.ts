import { Router } from 'express';
import { z } from 'zod';
import { db, audit } from '../db/index.js';
import { requireRole, hashPassword, ROLE_LABEL, type Role } from '../auth.js';
import { money, nz } from '@gv/shared';
import { ok, bad, uid, range } from './util.js';

/** باقي الأقسام: الدعم، الشيكات، الخشب، المصاريف، الصندوق، الموظفون، المستخدمون */
export const extra = Router();

function del(path: string, table: string) {
  extra.delete(`/${path}/:id`, requireRole('accountant'), (req, res) => {
    const id = Number(req.params.id);
    const before = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(id);
    if (!before) return bad(res, 'غير موجود', 404);
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    audit(table, id, 'delete', before, null, uid(req));
    ok(res, { deleted: true });
  });
}

/* ---------- الدعم والمسترد: سُلف للمزارعين تُسترد لاحقاً ---------- */
const subsidySchema = z.object({
  farmer_id: z.number().int(),
  farm_id: z.number().int().optional().nullable(),
  support: z.number().default(0),
  refund: z.number().default(0),
  date: z.string(),
  voucher_no: z.string().optional().nullable(),
  support_receiver: z.string().optional().nullable(),
  refund_receiver: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
});
extra.get('/subsidies', requireRole('accountant'), (req, res) => {
  const { from, to } = range(req);
  const farmer = req.query.farmer_id ? Number(req.query.farmer_id) : null;
  const rows = farmer
    ? db.prepare(`SELECT s.*, f.name farmer_name FROM subsidies s LEFT JOIN farmers f ON f.id=s.farmer_id WHERE s.farmer_id=? AND s.date BETWEEN ? AND ? ORDER BY s.date, s.id`).all(farmer, from, to)
    : db.prepare(`SELECT s.*, f.name farmer_name FROM subsidies s LEFT JOIN farmers f ON f.id=s.farmer_id WHERE s.date BETWEEN ? AND ? ORDER BY s.date DESC, s.id DESC`).all(from, to);
  ok(res, rows);
});
extra.get('/subsidies/balances', requireRole('accountant'), (_req, res) => {
  const rows = db.prepare(`SELECT s.farmer_id id, f.name, SUM(s.support) support, SUM(s.refund) refund, SUM(s.support) - SUM(s.refund) balance
    FROM subsidies s LEFT JOIN farmers f ON f.id=s.farmer_id GROUP BY s.farmer_id HAVING ABS(balance) > 0.001 ORDER BY balance DESC`).all() as any[];
  ok(res, rows.map((r) => ({ ...r, support: money(r.support), refund: money(r.refund), balance: money(r.balance) })));
});
extra.post('/subsidies', requireRole('accountant'), (req, res) => {
  const p = subsidySchema.parse(req.body);
  if (!p.support && !p.refund) return bad(res, 'أدخل مبلغ الدعم أو المسترد');
  const row = { ...p, farm_id: p.farm_id ?? 0, voucher_no: p.voucher_no ?? null, support_receiver: p.support_receiver ?? null, refund_receiver: p.refund_receiver ?? null, note: p.note ?? null };
  const info = db.prepare(`INSERT INTO subsidies (farmer_id,farm_id,support,refund,date,voucher_no,support_receiver,refund_receiver,note)
    VALUES (@farmer_id,@farm_id,@support,@refund,@date,@voucher_no,@support_receiver,@refund_receiver,@note)`).run(row);
  audit('subsidies', Number(info.lastInsertRowid), 'insert', null, row, uid(req));
  ok(res, db.prepare('SELECT * FROM subsidies WHERE id=?').get(info.lastInsertRowid));
});
del('subsidies', 'subsidies');

/* ---------- الشيكات ---------- */
extra.get('/cheques', requireRole('accountant'), (req, res) => {
  const status = String(req.query.status ?? 'all'); // all | pending | cashed
  const where = status === 'pending' ? 'WHERE cash_date IS NULL' : status === 'cashed' ? 'WHERE cash_date IS NOT NULL' : '';
  ok(res, db.prepare(`SELECT * FROM cheques ${where} ORDER BY date DESC, id DESC`).all());
});
extra.post('/cheques', requireRole('accountant'), (req, res) => {
  const { number, amount, name, date, note } = req.body;
  if (!Number(amount) || !date) return bad(res, 'المبلغ والتاريخ مطلوبان');
  const info = db.prepare(`INSERT INTO cheques (number,amount,name,date,note) VALUES (?,?,?,?,?)`).run(number ? Number(number) : null, Number(amount), name ?? null, date, note ?? null);
  audit('cheques', Number(info.lastInsertRowid), 'insert', null, req.body, uid(req));
  ok(res, db.prepare('SELECT * FROM cheques WHERE id=?').get(info.lastInsertRowid));
});
extra.put('/cheques/:id/cash', requireRole('accountant'), (req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM cheques WHERE id=?').get(id);
  if (!before) return bad(res, 'غير موجود', 404);
  const cash_date = req.body.cash_date ?? null; // null = إلغاء الصرف
  db.prepare('UPDATE cheques SET cash_date=? WHERE id=?').run(cash_date, id);
  audit('cheques', id, 'update', before, { cash_date }, uid(req));
  ok(res, db.prepare('SELECT * FROM cheques WHERE id=?').get(id));
});
del('cheques', 'cheques');

/* ---------- الخشب: عبوات مستردة على المشترين ---------- */
// مديونية الخشب = عبوات الأصناف المستردة المباعة للمشتري − ما أرجعه
extra.get('/crates/balances', (_req, res) => {
  const taken = db.prepare(`SELECT s.buyer_id, SUM(s.qty + s.qty_info) q FROM sale_lines s JOIN items i ON i.name = s.item_name AND i.returnable = 1 GROUP BY s.buyer_id`).all() as any[];
  const back = db.prepare(`SELECT buyer_id, SUM(qty) q FROM crate_returns GROUP BY buyer_id`).all() as any[];
  const buyers = new Map((db.prepare('SELECT id, name FROM buyers').all() as any[]).map((b) => [b.id, b.name]));
  const m = new Map<number, { taken: number; returned: number }>();
  for (const t of taken) m.set(t.buyer_id, { taken: nz(t.q), returned: 0 });
  for (const b of back) m.set(b.buyer_id, { taken: m.get(b.buyer_id)?.taken ?? 0, returned: nz(b.q) });
  ok(res, [...m.entries()].map(([id, v]) => ({ id, name: buyers.get(id) ?? '', ...v, balance: v.taken - v.returned }))
    .filter((r) => r.balance !== 0).sort((a, b) => b.balance - a.balance));
});
extra.get('/crates/returns', (req, res) => {
  const { from, to } = range(req);
  ok(res, db.prepare(`SELECT c.*, b.name buyer_name FROM crate_returns c LEFT JOIN buyers b ON b.id=c.buyer_id WHERE c.date BETWEEN ? AND ? ORDER BY c.id DESC`).all(from, to));
});
extra.post('/crates/returns', (req, res) => {
  const { buyer_id, qty, date, item_name, note } = req.body;
  if (!Number(qty)) return bad(res, 'العدد مطلوب');
  const info = db.prepare(`INSERT INTO crate_returns (buyer_id,item_name,qty,date,note,created_by) VALUES (?,?,?,?,?,?)`)
    .run(buyer_id, item_name ?? null, Number(qty), date, note ?? null, uid(req));
  ok(res, db.prepare('SELECT * FROM crate_returns WHERE id=?').get(info.lastInsertRowid));
});
del('crates/returns', 'crate_returns');

/* ---------- المصاريف ---------- */
extra.get('/expenses', requireRole('accountant'), (req, res) => {
  const { from, to } = range(req);
  ok(res, db.prepare('SELECT * FROM expenses WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC').all(from, to));
});
extra.post('/expenses', requireRole('accountant'), (req, res) => {
  const { date, name, amount } = req.body;
  if (!name || !Number(amount)) return bad(res, 'البيان والمبلغ مطلوبان');
  const info = db.prepare('INSERT INTO expenses (date,name,amount) VALUES (?,?,?)').run(date, String(name).trim(), Number(amount));
  audit('expenses', Number(info.lastInsertRowid), 'insert', null, req.body, uid(req));
  ok(res, db.prepare('SELECT * FROM expenses WHERE id=?').get(info.lastInsertRowid));
});
del('expenses', 'expenses');

/* ---------- الصندوق ---------- */
const CASH_KINDS = ['capital', 'bank', 'cash', 'old_commission', 'fees_paid', 'tax_paid'];
extra.get('/cash', requireRole('accountant'), (req, res) => {
  const { from, to } = range(req);
  const rows = db.prepare('SELECT * FROM cash_entries WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC').all(from, to);
  const totals = Object.fromEntries(CASH_KINDS.map((k) => [k, 0]));
  for (const r of db.prepare('SELECT kind, SUM(amount) s FROM cash_entries GROUP BY kind').all() as any[]) totals[r.kind] = money(nz(r.s));
  ok(res, { rows, totals });
});
extra.post('/cash', requireRole('accountant'), (req, res) => {
  const { kind, amount, date, note } = req.body;
  if (!CASH_KINDS.includes(kind)) return bad(res, 'نوع غير معروف');
  if (!Number(amount)) return bad(res, 'المبلغ مطلوب');
  const info = db.prepare('INSERT INTO cash_entries (kind,amount,date,note,created_by) VALUES (?,?,?,?,?)').run(kind, Number(amount), date, note ?? null, uid(req));
  audit('cash_entries', Number(info.lastInsertRowid), 'insert', null, req.body, uid(req));
  ok(res, db.prepare('SELECT * FROM cash_entries WHERE id=?').get(info.lastInsertRowid));
});
del('cash', 'cash_entries');

/* ---------- الموظفون ---------- */
// رصيد الموظف = الرواتب المستحقة − السلف − الدفعات
extra.get('/employees', requireRole('accountant'), (_req, res) => {
  const emps = db.prepare('SELECT * FROM employees ORDER BY active DESC, name').all() as any[];
  const sums = db.prepare(`SELECT employee_id, kind, SUM(amount) s FROM employee_entries GROUP BY employee_id, kind`).all() as any[];
  ok(res, emps.map((e) => {
    const g = (k: string) => nz(sums.find((s) => s.employee_id === e.id && s.kind === k)?.s);
    return { ...e, salary: money(g('salary')), advance: money(g('advance')), payment: money(g('payment')), balance: money(g('salary') - g('advance') - g('payment')) };
  }));
});
extra.post('/employees', requireRole('accountant'), (req, res) => {
  const { name, phone, start_date, base_salary } = req.body;
  if (!String(name ?? '').trim()) return bad(res, 'الاسم مطلوب');
  const info = db.prepare('INSERT INTO employees (name,phone,start_date,base_salary) VALUES (?,?,?,?)').run(String(name).trim(), phone ?? null, start_date ?? null, Number(base_salary) || 0);
  audit('employees', Number(info.lastInsertRowid), 'insert', null, req.body, uid(req));
  ok(res, db.prepare('SELECT * FROM employees WHERE id=?').get(info.lastInsertRowid));
});
extra.put('/employees/:id', requireRole('accountant'), (req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM employees WHERE id=?').get(id);
  if (!before) return bad(res, 'غير موجود', 404);
  const p: any = {};
  for (const k of ['name', 'phone', 'start_date']) if (k in req.body) p[k] = req.body[k];
  if ('base_salary' in req.body) p.base_salary = Number(req.body.base_salary) || 0;
  if ('active' in req.body) p.active = req.body.active ? 1 : 0;
  const keys = Object.keys(p);
  if (keys.length) db.prepare(`UPDATE employees SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...p, id });
  audit('employees', id, 'update', before, p, uid(req));
  ok(res, db.prepare('SELECT * FROM employees WHERE id=?').get(id));
});
extra.get('/employees/:id/entries', requireRole('accountant'), (req, res) => {
  ok(res, db.prepare('SELECT * FROM employee_entries WHERE employee_id=? ORDER BY date DESC, id DESC').all(Number(req.params.id)));
});
extra.post('/employees/:id/entries', requireRole('accountant'), (req, res) => {
  const { kind, amount, date, note } = req.body;
  if (!['salary', 'advance', 'payment'].includes(kind)) return bad(res, 'نوع غير معروف');
  if (!Number(amount)) return bad(res, 'المبلغ مطلوب');
  const info = db.prepare('INSERT INTO employee_entries (employee_id,kind,amount,date,note,created_by) VALUES (?,?,?,?,?,?)')
    .run(Number(req.params.id), kind, Number(amount), date, note ?? null, uid(req));
  ok(res, db.prepare('SELECT * FROM employee_entries WHERE id=?').get(info.lastInsertRowid));
});
del('employee-entries', 'employee_entries');

/* ---------- المستخدمون (صاحب العمل فقط) ---------- */
const userSchema = z.object({
  username: z.string().trim().min(2),
  display_name: z.string().trim().min(1),
  role: z.enum(['entry', 'accountant', 'owner']),
  password: z.string().min(6, 'كلمة السر 6 أحرف على الأقل').optional(),
  active: z.number().int().optional(),
});
const publicUser = (u: any) => ({ id: u.id, username: u.username, display_name: u.display_name, role: u.role, role_label: ROLE_LABEL[u.role as Role], active: u.active });
extra.get('/users', requireRole('owner'), (_req, res) => ok(res, (db.prepare('SELECT * FROM users ORDER BY id').all() as any[]).map(publicUser)));
extra.post('/users', requireRole('owner'), (req, res) => {
  const p = userSchema.parse(req.body);
  if (!p.password) return bad(res, 'كلمة السر مطلوبة');
  if (db.prepare('SELECT 1 FROM users WHERE username=?').get(p.username)) return bad(res, 'اسم المستخدم مستخدم');
  const info = db.prepare('INSERT INTO users (username,display_name,password_hash,role) VALUES (?,?,?,?)').run(p.username, p.display_name, hashPassword(p.password), p.role);
  audit('users', Number(info.lastInsertRowid), 'insert', null, { username: p.username, role: p.role }, uid(req));
  ok(res, publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid)));
});
extra.put('/users/:id', requireRole('owner'), (req, res) => {
  const id = Number(req.params.id);
  const before = db.prepare('SELECT * FROM users WHERE id=?').get(id) as any;
  if (!before) return bad(res, 'غير موجود', 404);
  const p = userSchema.partial().parse(req.body);
  // لا يُسمح بإزالة آخر صاحب عمل فعّال
  const demoting = (p.role && p.role !== 'owner') || p.active === 0;
  if (before.role === 'owner' && demoting) {
    const owners = (db.prepare(`SELECT COUNT(*) n FROM users WHERE role='owner' AND active=1`).get() as any).n;
    if (owners <= 1) return bad(res, 'يجب أن يبقى صاحب عمل واحد على الأقل');
  }
  const sets: any = {};
  if (p.display_name) sets.display_name = p.display_name;
  if (p.role) sets.role = p.role;
  if (p.active !== undefined) sets.active = p.active;
  if (p.password) sets.password_hash = hashPassword(p.password);
  const keys = Object.keys(sets);
  if (keys.length) db.prepare(`UPDATE users SET ${keys.map((k) => `${k}=@${k}`).join(',')} WHERE id=@id`).run({ ...sets, id });
  audit('users', id, 'update', publicUser(before), { ...p, password: p.password ? '***' : undefined }, uid(req));
  ok(res, publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)));
});
// تغيير كلمة السر للمستخدم نفسه
extra.put('/me/password', (req, res) => {
  const pw = String(req.body.password ?? '');
  if (pw.length < 6) return bad(res, 'كلمة السر 6 أحرف على الأقل');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(pw), uid(req));
  audit('users', uid(req), 'update', null, { password: '***' }, uid(req));
  ok(res, { done: true });
});

/* ---------- سجل التعديلات ---------- */
extra.get('/audit', requireRole('owner'), (req, res) => {
  const { from, to } = range(req);
  ok(res, db.prepare(`SELECT a.*, u.display_name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
    WHERE date(a.at) BETWEEN ? AND ? ORDER BY a.id DESC LIMIT 500`).all(from, to));
});
