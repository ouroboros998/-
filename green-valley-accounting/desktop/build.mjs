// يجمّع الخادم في ملف واحد وينسخ الواجهة المبنية إلى desktop/app
import { build } from 'esbuild';
import { cpSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(here, 'app');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [join(root, 'server', 'src', 'index.ts')],
  outfile: join(out, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // مكتبات CommonJS داخل حزمة ESM تحتاج require
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'warning',
});

const clientDist = join(root, 'client', 'dist');
if (!existsSync(clientDist)) throw new Error('ابنِ الواجهة أولاً: npm run build --workspace client');
cpSync(clientDist, join(out, 'client'), { recursive: true });
// أداة جلب البيانات من البرنامج القديم
cpSync(join(root, 'migrate', 'export-access.ps1'), join(out, 'migrate', 'export-access.ps1'));
cpSync(join(root, 'migrate', 'access-tables.json'), join(out, 'migrate', 'access-tables.json'));
console.log('bundled ->', out);
