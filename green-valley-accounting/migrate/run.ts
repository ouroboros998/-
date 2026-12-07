/**
 * تشغيل النقل من سطر الأوامر:
 *   MIGRATE_DIR=<مجلد NDJSON> GV_DB=<ملف الوجهة> node --import tsx migrate/run.ts
 * (من داخل البرنامج: الإعدادات ← جلب من البرنامج القديم)
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { migrateLegacy } from '../server/src/legacy/migrate.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIR = process.env.MIGRATE_DIR ?? join(__dirname, 'data');
const DB_PATH = process.env.GV_DB ?? join(__dirname, '..', 'server', 'data', 'migrated.db');
mkdirSync(dirname(DB_PATH), { recursive: true });
console.log(migrateLegacy(DIR, DB_PATH));
