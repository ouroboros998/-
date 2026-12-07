import { Router } from 'express';
import { z } from 'zod';
import { db, getSettings, audit } from '../db/index.js';
import { hashPassword, login, logout, requireAuth } from '../auth.js';
import { ok, bad } from './util.js';

/** مسارات لا تحتاج تسجيل دخول: حالة الإعداد، الإعداد الأول، الدخول */
export const publicRoutes = Router();

const hasUsers = () => ((db.prepare('SELECT COUNT(*) n FROM users').get() as any).n as number) > 0;

publicRoutes.get('/setup/status', (_req, res) => {
  const s = getSettings();
  ok(res, { setup_done: !!s.setup_done, has_users: hasUsers(), shop_title: s.shop_title, paper_size: s.paper_size });
});

const setupSchema = z.object({
  company: z.object({
    shop_title: z.string().trim().min(1, 'اسم الشركة مطلوب'),
    business_type: z.string().default(''),
    market_place: z.string().default(''),
    phone1: z.string().default(''),
    phone2: z.string().default(''),
    office_phone: z.string().default(''),
    fax: z.string().default(''),
    tax_rate: z.number().min(0).max(1),
    porterage_rate: z.number().min(0),
    default_commission: z.number().min(0).max(1),
    default_buyer_fee: z.number().min(0).max(1),
    import_fee_rate: z.number().min(0).max(1),
    paper_size: z.enum(['A4', 'A5']).default('A4'),
  }).optional(),
  owner: z.object({
    username: z.string().trim().min(2, 'اسم المستخدم قصير'),
    display_name: z.string().trim().min(1),
    password: z.string().min(6, 'كلمة السر 6 أحرف على الأقل'),
  }),
});

/** الإعداد الأول: بيانات الشركة + حساب صاحب العمل. يعمل مرة واحدة فقط. */
publicRoutes.post('/setup', (req, res) => {
  if (hasUsers()) return bad(res, 'تم الإعداد مسبقاً', 409);
  const p = setupSchema.parse(req.body);
  const s = getSettings();
  if (!s.setup_done && !p.company) return bad(res, 'بيانات الشركة مطلوبة');
  db.exec('BEGIN');
  try {
    if (p.company) {
      const keys = Object.keys(p.company);
      db.prepare(`UPDATE settings SET ${keys.map((k) => `${k}=@${k}`).join(',')}, setup_done=1, updated_at=datetime('now') WHERE id=1`).run(p.company as any);
    }
    const info = db.prepare(`INSERT INTO users (username, display_name, password_hash, role) VALUES (?,?,?,'owner')`)
      .run(p.owner.username, p.owner.display_name, hashPassword(p.owner.password));
    audit('users', Number(info.lastInsertRowid), 'insert', null, { username: p.owner.username, role: 'owner' }, null);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  const session = login(p.owner.username, p.owner.password)!;
  ok(res, session);
});

publicRoutes.post('/login', (req, res) => {
  const { username, password } = req.body ?? {};
  const r = login(String(username ?? ''), String(password ?? ''));
  if (!r) {
    audit('attempts', null, 'denied', null, { attempt: 'login_failed', username: String(username ?? '').slice(0, 40) }, null);
    return bad(res, 'اسم المستخدم أو كلمة السر غير صحيحة', 401);
  }
  ok(res, r);
});

publicRoutes.post('/logout', requireAuth, (req, res) => {
  logout((req.headers.authorization ?? '').slice(7));
  ok(res, { done: true });
});

publicRoutes.get('/me', requireAuth, (req, res) => ok(res, req.user));
