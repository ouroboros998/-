import type { Response, Request } from 'express';

export const ok = <T>(res: Response, data: T) => res.json({ ok: true, data });
export const bad = (res: Response, msg: string, code = 400) => res.status(code).json({ ok: false, error: msg });
export const uid = (req: Request) => req.user?.id ?? null;
export const todayStr = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const range = (req: Request) => ({
  from: String(req.query.from ?? '0000-01-01'),
  to: String(req.query.to ?? '9999-12-31'),
});
