import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { initSchema, archiveDb, runWithDb } from './db/index.js';
import { requireAuth } from './auth.js';
import { publicRoutes } from './routes/public.js';
import { core } from './routes/core.js';
import { extra } from './routes/extra.js';
import { posting } from './routes/posting.js';
import { bad } from './routes/util.js';
import { years } from './routes/years.js';
import { edits } from './routes/edits.js';
import { reports2 } from './routes/reports2.js';
import { legacy } from './routes/legacy.js';

initSchema();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// السنة المختارة: الحالية افتراضياً، أو سنة من الأرشيف
app.use('/api', (req, res, next) => {
  const y = req.get('x-mizan-year');
  if (!y) return next();
  const d = archiveDb(y);
  if (!d) return bad(res, `سنة ${y} غير موجودة بالأرشيف`, 404);
  runWithDb(d, () => next());
});
app.use('/api', publicRoutes);
app.use('/api', requireAuth, core);
app.use('/api', requireAuth, extra);
app.use('/api', requireAuth, posting);
app.use('/api', requireAuth, years);
app.use('/api', requireAuth, edits);
app.use('/api', requireAuth, reports2);
app.use('/api', requireAuth, legacy);
app.use('/api', (_req, res) => bad(res, 'مسار غير موجود', 404));

// الواجهة المبنية تُخدم من نفس المنفذ
const CLIENT_DIST = process.env.GV_CLIENT_DIST ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'client', 'dist');
if (existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(join(CLIENT_DIST, 'index.html')));
}

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.issues) return bad(res, err.issues.map((i: any) => i.message).join('، '));
  if (String(err?.message ?? '').includes('UNIQUE')) return bad(res, 'القيمة مكررة');
  console.error(err);
  bad(res, err?.message ?? 'خطأ داخلي', 500);
});

const PORT = Number(process.env.PORT ?? 4000);
// برنامج سطح المكتب يمرّر 127.0.0.1: لا يُفتح شيء على الشبكة
const HOST = process.env.GV_HOST ?? '127.0.0.1';
/** يُحل بالمنفذ الفعلي عند جاهزية الخادم */
export const ready: Promise<number> = new Promise((resolve, reject) => {
  const srv = app.listen(PORT, HOST, () => {
    const port = (srv.address() as any).port as number;
    console.log(`الخادم يعمل: http://localhost:${port}`);
    resolve(port);
  });
  srv.on('error', reject);
});
