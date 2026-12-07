import { Router } from 'express';
import { existsSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { db, audit, initSchema, DATA_DIR, archiveFile, ARCHIVE_DIR, currentDbIsArchive } from '../db/index.js';
import { requireRole } from '../auth.js';
import { migrateLegacy } from '../legacy/migrate.js';
import { ok, bad, uid } from './util.js';

/**
 * جلب البيانات من البرنامج القديم (ملف Access) من داخل ميزان:
 * تصدير الجداول (للقراءة فقط، الملف الأصلي ما بيتعدّل) ← ملف ميزان مؤقت ← مطابقة الفواتير ← اعتماد.
 * ممكن تنجلب كسنة حالية (بتحل محل البيانات بعد نسخة احتياطية) أو كسنة بالأرشيف.
 */
export const legacy = Router();

const here = dirname(fileURLToPath(import.meta.url));
function scriptDir() {
  const c = [process.env.GV_MIGRATE_DIR, join(here, 'migrate'), join(here, '..', '..', '..', 'migrate'), join(here, '..', 'migrate')].filter(Boolean) as string[];
  return c.find((d) => existsSync(join(d, 'export-access.ps1')));
}

function exportAccess(mdb: string, out: string): Promise<string> {
  const dir = scriptDir();
  if (!dir) return Promise.reject(new Error('ملف التصدير مش موجود مع البرنامج'));
  return new Promise((resolve, reject) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(dir, 'export-access.ps1'), '-MdbPath', mdb, '-OutDir', out], { windowsHide: true });
    let log = '';
    p.stdout.on('data', (d) => (log += d)); p.stderr.on('data', (d) => (log += d));
    const t = setTimeout(() => { p.kill(); reject(new Error('التصدير طوّل كثير (أكثر من 10 دقائق)')); }, 600000);
    p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve(log) : reject(new Error('تعذّر قراءة ملف البرنامج القديم. تأكد إنه Access Database Engine منزّل وإنه الملف مش مقفول.\n' + log.slice(-600))); });
  });
}

const DATA_TABLES = ['farms', 'farmers', 'buyers', 'items', 'shipments', 'intake_lines', 'invoices', 'sale_lines', 'buyer_payments', 'farmer_payouts', 'subsidies'];

legacy.post('/legacy/import', requireRole('owner'), async (req, res) => {
  if (currentDbIsArchive()) return bad(res, 'ارجع للسنة الحالية أول');
  const mdb = String(req.body.path ?? '').trim().replace(/^"|"$/g, '');
  const mode = req.body.mode === 'archive' ? 'archive' : 'current';
  const year = String(req.body.year ?? '');
  if (!mdb || !existsSync(mdb)) return bad(res, 'الملف مش موجود. اكتب المسار كامل، مثلاً D:\\الوادي الأخضر 2025.mdb');
  if (!['.mdb', '.accdb'].includes(extname(mdb).toLowerCase())) return bad(res, 'لازم يكون ملف Access (mdb)');
  if (mode === 'archive' && !/^\d{4}$/.test(year)) return bad(res, 'اكتب سنة الأرشيف (مثلاً 2025)');
  if (mode === 'archive' && existsSync(archiveFile(year))) return bad(res, `في أرشيف لسنة ${year} من قبل`);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const work = join(DATA_DIR, 'import-tmp', stamp);
  mkdirSync(work, { recursive: true });
  try {
    await exportAccess(mdb, join(work, 'ndjson'));
    const staging = join(work, 'staging.db');
    const r = migrateLegacy(join(work, 'ndjson'), staging);

    if (mode === 'archive') {
      mkdirSync(ARCHIVE_DIR, { recursive: true });
      copyFileSync(staging, archiveFile(year));
    } else {
      // نسخة احتياطية من الحالي قبل الاستبدال
      const bk = join(DATA_DIR, 'backups'); mkdirSync(bk, { recursive: true });
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      db.exec(`VACUUM INTO '${join(bk, `before-import-${stamp}.db`).replace(/'/g, "''")}'`);
      db.exec(`ATTACH DATABASE '${staging.replace(/'/g, "''")}' AS s`);
      db.exec('PRAGMA foreign_keys = OFF');
      db.exec('BEGIN');
      try {
        for (const t of [...DATA_TABLES].reverse()) db.exec(`DELETE FROM main.${t}`);
        db.exec('DELETE FROM main.day_closings');
        for (const t of DATA_TABLES) {
          const mainCols = new Set((db.prepare(`PRAGMA main.table_info(${t})`).all() as any[]).map((c) => c.name));
          const cols = (db.prepare(`PRAGMA s.table_info(${t})`).all() as any[]).map((c) => c.name).filter((c) => mainCols.has(c));
          db.exec(`INSERT INTO main.${t} (${cols.join(',')}) SELECT ${cols.join(',')} FROM s.${t}`);
        }
        const h = db.prepare('SELECT * FROM s.settings WHERE id=1').get() as any;
        if (h?.shop_title) db.prepare(`UPDATE main.settings SET shop_title=?, business_type=?, market_place=?, phone1=?, phone2=?, office_phone=?, fax=? WHERE id=1`)
          .run(h.shop_title, h.business_type, h.market_place, h.phone1, h.phone2, h.office_phone, h.fax);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); db.exec('DETACH DATABASE s'); }
      initSchema();
    }
    audit('legacy_import', null, 'insert', null, { path: mdb, mode, year, counts: r.counts, checked: r.checked, grossMismatch: r.grossMismatch }, uid(req));
    ok(res, { mode, year, ...r });
  } catch (e: any) {
    bad(res, e.message ?? String(e), 500);
  } finally {
    try { rmSync(work, { recursive: true, force: true }); } catch { /* */ }
  }
});
