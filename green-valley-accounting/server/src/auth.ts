import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, audit } from './db/index.js';

export type Role = 'entry' | 'accountant' | 'owner';
const RANK: Record<Role, number> = { entry: 1, accountant: 2, owner: 3 };

export interface SessionUser { id: number; username: string; display_name: string; role: Role }

/** كلمة السر تُحفظ مشفّرة (scrypt + ملح)، لا نصاً ظاهراً كما في البرنامج القديم */
export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, saltHex, hashHex] = stored.split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const hash = Buffer.from(hashHex, 'hex');
  const test = scryptSync(pw, Buffer.from(saltHex, 'hex'), hash.length);
  return timingSafeEqual(hash, test);
}

// الجلسات في الذاكرة: تنتهي بإغلاق البرنامج
const sessions = new Map<string, { user: SessionUser; last: number }>();
const IDLE_MS = 12 * 60 * 60 * 1000;

export function login(username: string, password: string): { token: string; user: SessionUser } | null {
  const u = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(username.trim()) as any;
  if (!u || !verifyPassword(password, u.password_hash)) return null;
  const token = randomBytes(24).toString('hex');
  const user: SessionUser = { id: u.id, username: u.username, display_name: u.display_name, role: u.role };
  sessions.set(token, { user, last: Date.now() });
  return { token, user };
}
export function logout(token: string) { sessions.delete(token); }

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user?: SessionUser } }
}

/** يطلب تسجيل الدخول لكل /api عدا المسارات العامة */
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const h = req.headers.authorization ?? '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const s = token ? sessions.get(token) : undefined;
  if (!s || Date.now() - s.last > IDLE_MS) {
    if (s) sessions.delete(token);
    return res.status(401).json({ ok: false, error: 'سجّل الدخول أولاً' });
  }
  s.last = Date.now();
  req.user = s.user;
  next();
}

/** يسمح للدور المطلوب وما فوقه */
export const requireRole = (min: Role) => (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || RANK[req.user.role] < RANK[min]) {
    // محاولات التعديل: كل طلب انرفض لعدم الصلاحية بينسجل
    if (req.user) try { audit('attempts', null, 'denied', null, { method: req.method, path: req.originalUrl, need: min }, req.user.id); } catch { /* */ }
    return res.status(403).json({ ok: false, error: 'لا تملك صلاحية لهذا الإجراء' });
  }
  next();
};

export const ROLE_LABEL: Record<Role, string> = { entry: 'مدخل بيانات', accountant: 'محاسب', owner: 'صاحب العمل' };
