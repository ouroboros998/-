import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SCHEMA_SQL } from './schema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const DB_PATH = process.env.GV_DB ?? join(__dirname, '..', '..', 'data', 'app.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const DATA_DIR = dirname(DB_PATH);
export const ARCHIVE_DIR = join(DATA_DIR, 'archive');
export const MAIN_DB_PATH = DB_PATH;

function openFile(path: string) {
  const d = new DatabaseSync(path);
  d.exec('PRAGMA journal_mode = WAL');
  d.exec('PRAGMA foreign_keys = ON');
  return d;
}
const mainDb = openFile(DB_PATH);

/**
 * الأرشيف: كل سنة مفرّغة تنحفظ بملف لحالها (archive/2026.db) وبتضل تنفتح وتتعدّل.
 * كل طلب بيشتغل على السنة اللي اختارها المستخدم (ترويسة X-Mizan-Year)، والافتراضي السنة الحالية.
 */
const yearStore = new AsyncLocalStorage<DatabaseSync>();
const archives = new Map<string, DatabaseSync>();
export function archiveFile(year: string) { return join(ARCHIVE_DIR, `${year}.db`); }
export function listArchives() {
  if (!existsSync(ARCHIVE_DIR)) return [] as { year: string; size: number; modified: string }[];
  return readdirSync(ARCHIVE_DIR).filter((f) => /^\d{4}\.db$/.test(f)).map((f) => {
    const st = statSync(join(ARCHIVE_DIR, f));
    return { year: f.slice(0, 4), size: st.size, modified: st.mtime.toISOString() };
  }).sort((a, b) => b.year.localeCompare(a.year));
}
export function archiveDb(year: string): DatabaseSync | null {
  if (!/^\d{4}$/.test(year)) return null;
  let d = archives.get(year);
  if (!d) {
    if (!existsSync(archiveFile(year))) return null;
    d = openFile(archiveFile(year));
    archives.set(year, d);
    yearStore.run(d, () => initSchema());
  }
  return d;
}
export function runWithDb<T>(d: DatabaseSync, fn: () => T): T { return yearStore.run(d, fn); }
export function currentDbIsArchive() { const d = yearStore.getStore(); return !!d && d !== mainDb; }
export function mainDatabase() { return mainDb; }

/** db بيوجّه كل استدعاء لقاعدة السنة المختارة بهذا الطلب */
export const db: DatabaseSync = new Proxy({} as DatabaseSync, {
  get(_t, prop) {
    const d = (yearStore.getStore() ?? mainDb) as any;
    const v = d[prop];
    return typeof v === 'function' ? v.bind(d) : v;
  },
});

/** يضيف عموداً لقاعدة قديمة إن لم يكن موجوداً */
function addColumn(table: string, col: string, def: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as any[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}

/** إنشاء الجداول وترقية القواعد الأقدم */
export function initSchema(): void {
  db.exec(SCHEMA_SQL);
  addColumn('settings', 'setup_done', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('settings', 'paper_size', "TEXT NOT NULL DEFAULT 'A4'");
  addColumn('items', 'returnable', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('items', 'municipal_rate', 'REAL NOT NULL DEFAULT 0');
  addColumn('settings', 'invoice_base', 'INTEGER NOT NULL DEFAULT 0');   // آخر رقم فاتورة قبل التفريغ السنوي
  addColumn('settings', 'year_label', "TEXT NOT NULL DEFAULT ''");       // السنة الحالية (للأرشفة)
  addColumn('settings', 'archived_from', "TEXT NOT NULL DEFAULT ''");    // بملف الأرشيف: من أي سنة
  addColumn('settings', 'default_porterage', 'REAL NOT NULL DEFAULT 1');       // العتالة الافتراضية للمزارع
  addColumn('settings', 'low_commission_rate', 'REAL NOT NULL DEFAULT 0.03');  // مزارعين الكمسيون المخفّض («3%»)
  addColumn('settings', 'refund_rate', 'REAL NOT NULL DEFAULT 0.02');          // «المرتجع» من خام مزارعين الكمسيون المخفّض
  addColumn('settings', 'external_buyer_fee', 'REAL NOT NULL DEFAULT 0');      // رسوم المشتري الخارجي
  addColumn('settings', 'print_header', "TEXT NOT NULL DEFAULT ''");          // الكليشيه: سطر إضافي برأس الطباعة
  addColumn('settings', 'print_footer', "TEXT NOT NULL DEFAULT ''");          // سطر بأسفل الفواتير
  addColumn('settings', 'default_seller_fee', 'REAL NOT NULL DEFAULT 0');   // رسوم البلدية الافتراضية على المزارع
  db.prepare(`INSERT OR IGNORE INTO settings (id) VALUES (1)`).run();
  // قاعدة شركة قائمة (منقولة من البرنامج القديم): بياناتها موجودة، فلا نعيد سؤالها
  db.prepare(`UPDATE settings SET setup_done=1 WHERE id=1 AND setup_done=0 AND shop_title <> ''`).run();
  db.prepare(`INSERT OR IGNORE INTO farms (id, name) VALUES (0, 'بدون مزرعة')`).run();
  // المشتري 9999: حساب «تفريغ» لصناديق تالفة أو لم تُبع أو أخذها المزارع — عدد فقط بلا سعر
  db.prepare(`INSERT OR IGNORE INTO buyers (id, name, buyer_fee_rate, classification, is_internal) VALUES (?, 'تفريغ', 0, 1, 1)`).run(UNLOAD_BUYER);
  db.prepare(`UPDATE buyers SET name='تفريغ', buyer_fee_rate=0, is_internal=1 WHERE id=? AND name LIKE '(غير معرّف%'`).run(UNLOAD_BUYER);
}

/** رقم المشتري الخاص بالتفريغ (كما في البرنامج القديم) */
export const UNLOAD_BUYER = 9999;

export function getSettings() {
  return db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, any>;
}

/** سجل التدقيق: من غيّر ماذا ومتى */
export function audit(table: string, rowId: number | null, action: 'insert' | 'update' | 'delete' | 'transfer' | 'denied', before: unknown, after: unknown, userId: number | null) {
  db.prepare(`INSERT INTO audit_log (table_name,row_id,action,before_json,after_json,user_id) VALUES (?,?,?,?,?,?)`)
    .run(table, rowId, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, userId);
}
