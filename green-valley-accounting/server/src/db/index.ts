import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const DB_PATH = process.env.GV_DB ?? join(__dirname, '..', '..', 'data', 'green-valley.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

/** إنشاء الجداول إن لم تكن موجودة */
export function initSchema(): void {
  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
  db.exec(schema);
  db.prepare(
    `INSERT OR IGNORE INTO settings (id, shop_title, business_type, market_place)
     VALUES (1, 'مؤسسة الوادي الأخضر', 'تجارة و كمسيون خضار و فواكه', 'سوق الخضار المركزي')`
  ).run();
  db.prepare(`INSERT OR IGNORE INTO farms (id, name) VALUES (0, 'بدون مزرعة')`).run();
}

export function getSettings() {
  return db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown>;
}
