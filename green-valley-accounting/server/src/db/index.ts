import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SCHEMA_SQL } from './schema.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const DB_PATH = process.env.GV_DB ?? join(__dirname, '..', '..', 'data', 'app.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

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
export function audit(table: string, rowId: number | null, action: 'insert' | 'update' | 'delete', before: unknown, after: unknown, userId: number | null) {
  db.prepare(`INSERT INTO audit_log (table_name,row_id,action,before_json,after_json,user_id) VALUES (?,?,?,?,?,?)`)
    .run(table, rowId, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, userId);
}
