/**
 * نقل بيانات ملف Access القديم (المصدَّرة NDJSON) إلى قاعدة SQLite الجديدة،
 * ثم التحقق من مطابقة إجماليات الفواتير لما حسبه البرنامج القديم.
 *
 * التشغيل:  MIGRATE_DIR=<مجلد البيانات> GV_DB=<ملف الوجهة> node --import tsx migrate/run.ts
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { netToFarmer, gross, money, type SaleLine } from '../shared/src/calc.ts';
import { SCHEMA_SQL } from '../server/src/db/schema.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIR = process.env.MIGRATE_DIR ?? join(__dirname, 'data');
const DB_PATH = process.env.GV_DB ?? join(__dirname, '..', 'server', 'data', 'migrated.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

function load(name: string): any[] {
  const p = join(DIR, name + '.ndjson');
  return readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
const num = (v: any): number => (v === null || v === undefined || v === '' ? 0 : Number(v));
const str = (v: any): string | null => (v === null || v === undefined ? null : String(v).trim());

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = OFF');
db.exec(SCHEMA_SQL);
// صفحة بيضاء
for (const t of ['sale_lines','buyer_payments','farmer_payouts','intake_lines','invoices','shipments','farmers','buyers','items','farms','subsidies']) db.exec(`DELETE FROM ${t}`);
db.prepare(`INSERT OR IGNORE INTO farms (id,name) VALUES (0,'بدون مزرعة')`).run();

const tx = (fn: () => void) => { db.exec('BEGIN'); try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } };

// ---- الترويسة → الإعدادات ----
const header = load('header')[0];
db.prepare(`INSERT OR IGNORE INTO settings (id) VALUES (1)`).run();
if (header) {
  db.prepare(`UPDATE settings SET shop_title=@a, business_type=@b, market_place=@c, phone1=@d, phone2=@e, office_phone=@f, fax=@g WHERE id=1`).run({
    a: str(header['ترويسة']) ?? '', b: str(header['نوع العمل']) ?? '', c: str(header['مكان السوق']) ?? '',
    d: str(header['خلوي1']) ?? '', e: str(header['خلوي2']) ?? '', f: str(header['مكتب']) ?? '', g: str(header['فاكس']) ?? '',
  });
}

// ---- الجداول الأساسية ----
const farmerRate = new Map<number, { c: number; s: number; p: number }>();
const buyerRate = new Map<number, number>();
const itemIdByName = new Map<string, number>();

tx(() => {
  for (const f of load('farms')) db.prepare('INSERT OR IGNORE INTO farms (id,name) VALUES (?,?)').run(num(f['معرفالمزرعة']), str(f['المزرعة']) ?? '');
  const insF = db.prepare(`INSERT OR IGNORE INTO farmers (id,name,kind,commission_rate,seller_fee_rate,porterage) VALUES (?,?,?,?,?,?)`);
  for (const f of load('farmers')) {
    const id = num(f['معرفالبائع']);
    const c = num(f['كمسيون']), s = num(f['رسوم بائع']), p = f['عتالة'] === null ? 1 : num(f['عتالة']);
    insF.run(id, str(f['البائع']) ?? String(id), 'local', c, s, p);
    farmerRate.set(id, { c, s, p });
  }
  const insB = db.prepare(`INSERT OR IGNORE INTO buyers (id,name,buyer_fee_rate,classification) VALUES (?,?,?,?)`);
  for (const b of load('buyers')) {
    const id = num(b['معرفالمشتري']);
    const bf = num(b['رسوم ش']);
    insB.run(id, str(b['المشتري']) ?? String(id), bf, num(b['تصنيف']) || 1);
    buyerRate.set(id, bf);
  }
  const insI = db.prepare(`INSERT OR IGNORE INTO items (name,default_mode) VALUES (?,?)`);
  for (const it of load('items')) { const nm = str(it['الصنف']); if (nm) insI.run(nm, 'piece'); }
  for (const row of db.prepare('SELECT id,name FROM items').all() as any[]) itemIdByName.set(row.name, row.id);
});

// ---- ضمان وجود أي معرّف مشار إليه في اليومية ----
function ensureFarmer(id: number) {
  if (farmerRate.has(id)) return;
  db.prepare('INSERT OR IGNORE INTO farmers (id,name,kind,commission_rate,seller_fee_rate,porterage) VALUES (?,?,?,?,?,?)').run(id, '(غير معرّف ' + id + ')', 'local', 0.06, 0, 1);
  farmerRate.set(id, { c: 0.06, s: 0, p: 1 });
}
function ensureBuyer(id: number) {
  if (buyerRate.has(id)) return;
  db.prepare('INSERT OR IGNORE INTO buyers (id,name,buyer_fee_rate,classification) VALUES (?,?,?,?)').run(id, '(غير معرّف ' + id + ')', 0.02, 1);
  buyerRate.set(id, 0.02);
}
function ensureFarm(id: number) {
  db.prepare('INSERT OR IGNORE INTO farms (id,name) VALUES (?,?)').run(id, '(مزرعة ' + id + ')');
}
function ensureItem(name: string | null): { id: number | null; name: string } {
  if (!name) return { id: null, name: '' };
  if (!itemIdByName.has(name)) {
    const info = db.prepare('INSERT OR IGNORE INTO items (name,default_mode) VALUES (?,?)').run(name, 'piece');
    itemIdByName.set(name, Number(info.lastInsertRowid));
  }
  return { id: itemIdByName.get(name)!, name };
}

// ---- اليومية ----
const journal = load('journal');
const shipmentId = new Map<string, number>();
const invoiceId = new Map<string, number>();
const counts = { sale: 0, payment: 0, payout: 0, intake: 0, skip: 0 };

const insShip = db.prepare(`INSERT INTO shipments (farmer_id,shipment_no,date,car_no,farm_id) VALUES (?,?,?,?,?)`);
const insInv = db.prepare(`INSERT INTO invoices (invoice_no,farmer_id,date) VALUES (?,?,?)`);
const insSale = db.prepare(`INSERT INTO sale_lines
  (invoice_id,invoice_no,farmer_id,shipment_no,buyer_id,farm_id,item_id,item_name,mode,qty,qty_info,unloaded,weight,price,
   commission_rate,seller_fee_rate,buyer_fee_rate,tax_rate,porterage,porterage_rate,import_fee_rate,wages,wages2,date,note)
  VALUES (@invoice_id,@invoice_no,@farmer_id,@shipment_no,@buyer_id,@farm_id,@item_id,@item_name,@mode,@qty,@qty_info,@unloaded,@weight,@price,
   @commission_rate,@seller_fee_rate,@buyer_fee_rate,@tax_rate,@porterage,@porterage_rate,@import_fee_rate,@wages,@wages2,@date,@note)`);
const insPay = db.prepare(`INSERT INTO buyer_payments (buyer_id,amount,method,date,note) VALUES (?,?,?,?,?)`);
const insOut = db.prepare(`INSERT INTO farmer_payouts (farmer_id,amount,received_by,delivered_by,date) VALUES (?,?,?,?,?)`);
const insIntake = db.prepare(`INSERT INTO intake_lines (shipment_id,item_id,item_name,qty,date,car_no) VALUES (?,?,?,?,?,?)`);

function getShipment(farmerId: number, shipNo: number, date: string, farmId: number, carNo: string | null): number {
  const key = farmerId + '/' + shipNo;
  if (shipmentId.has(key)) return shipmentId.get(key)!;
  ensureFarmer(farmerId); ensureFarm(farmId);
  const id = Number(insShip.run(farmerId, shipNo, date, carNo, farmId).lastInsertRowid);
  shipmentId.set(key, id);
  return id;
}
function getInvoice(invNo: number, farmerId: number, date: string): number {
  const key = invNo + '/' + farmerId;
  if (invoiceId.has(key)) return invoiceId.get(key)!;
  const id = Number(insInv.run(invNo, farmerId, date).lastInsertRowid);
  invoiceId.set(key, id);
  return id;
}

tx(() => {
  for (const r of journal) {
    const date = str(r['التاريخ']) ?? '2026-01-01';
    const qbd = num(r['قبض']);
    const sahb = num(r['سحب البائع']);
    const qty = num(r['العدد']);
    const qty1 = num(r['العدد1']);
    const weight = num(r['الوزن']);
    const price = num(r['السعر']);
    const tasbit = r['التثبيت'];
    const note = str(r['ملاحظات']);

    if (qbd !== 0) {                               // قبض من مشتري
      const bid = num(r['معرفالمشتري']); ensureBuyer(bid);
      insPay.run(bid, qbd, 'cash', date, note ?? 'دفعة');
      counts.payment++; continue;
    }
    if (sahb !== 0) {                              // سحب لمزارع
      const fid = num(r['معرفالبائع']); ensureFarmer(fid);
      insOut.run(fid, sahb, str(r['إسم المستلم']), str(r['إسم المسلم']), str(r['تاريخ السحب']) ?? date);
      counts.payout++; continue;
    }
    if (qty !== 0 || weight !== 0 || qty1 !== 0 || num(r['تفريغ']) !== 0) { // سطر بيع أو تفريغ (المشتري 9999)
      const fid = num(r['معرفالبائع']); const bid = num(r['معرفالمشتري']);
      ensureFarmer(fid); ensureBuyer(bid);
      const farmId = num(r['معرفالمزرعة']); ensureFarm(farmId);
      const fr = farmerRate.get(fid)!;
      const item = ensureItem(str(r['الصنف']));
      const shipNo = num(r['الشحنة']);
      const invNo = r['رقم الفاتورة'] === null ? null : num(r['رقم الفاتورة']);
      const importFee = num(r['ضريبة مستورد']);
      insSale.run({
        invoice_id: invNo !== null ? getInvoice(invNo, fid, date) : null,
        invoice_no: invNo,
        farmer_id: fid,
        shipment_no: shipNo,
        buyer_id: bid,
        farm_id: farmId,
        item_id: item.id,
        item_name: item.name,
        mode: importFee ? (qty1 ? 'import_weight' : 'import_piece') : (qty1 || weight ? 'weight' : 'piece'),
        qty, qty_info: qty1, unloaded: num(r['تفريغ']), weight, price,
        commission_rate: fr.c, seller_fee_rate: fr.s, buyer_fee_rate: buyerRate.get(bid) ?? 0.02,
        tax_rate: num(r['الضريبة']), porterage: fr.p, porterage_rate: 0.01, import_fee_rate: importFee,
        wages: num(r['أجور']), wages2: num(r['أجور1']), date, note,
      });
      if (tasbit !== null && num(tasbit) !== 0) {
        const sid = getShipment(fid, shipNo, date, farmId, str(r['نرقيم السيارة']));
        insIntake.run(sid, item.id, item.name, num(tasbit), date, str(r['نرقيم السيارة']));
      }
      counts.sale++; continue;
    }
    if (tasbit !== null && num(tasbit) !== 0) {    // تثبيت فقط
      const fid = num(r['معرفالبائع']); ensureFarmer(fid);
      const farmId = num(r['معرفالمزرعة']); ensureFarm(farmId);
      const item = ensureItem(str(r['الصنف']));
      const sid = getShipment(fid, num(r['الشحنة']), date, farmId, str(r['نرقيم السيارة']));
      insIntake.run(sid, item.id, item.name, num(tasbit), date, str(r['نرقيم السيارة']));
      counts.intake++; continue;
    }
    counts.skip++;
  }
});

console.log('أُدخلت الحركات:', counts);

// ---- التحقق: مقارنة إجماليات الفواتير بالبرنامج القديم ----
const legacy = load('legacy_invoice_totals');
const byInv = new Map<string, { gross: number; net: number }>();
for (const r of db.prepare('SELECT * FROM sale_lines WHERE invoice_no IS NOT NULL').all() as any[]) {
  const key = num(r.invoice_no) + '/' + num(r.farmer_id);
  const l: SaleLine = {
    qty: r.qty, qty_info: r.qty_info, weight: r.weight, price: r.price,
    commission_rate: r.commission_rate, seller_fee_rate: r.seller_fee_rate, buyer_fee_rate: r.buyer_fee_rate,
    tax_rate: r.tax_rate, porterage: r.porterage, porterage_rate: r.porterage_rate,
    import_fee_rate: r.import_fee_rate, wages: r.wages, wages2: r.wages2,
  };
  const cur = byInv.get(key) ?? { gross: 0, net: 0 };
  cur.gross += gross(l); cur.net += netToFarmer(l);
  byInv.set(key, cur);
}
// الجدول القديم قد يقسم الفاتورة الواحدة على أكثر من تاريخ: نجمعها أولاً
const legacyByInv = new Map<string, { gross: number; net: number }>();
for (const lr of legacy) {
  const invNo = lr['رقم الفاتورة']; if (invNo === null) continue;
  const key = num(invNo) + '/' + num(lr['معرفالبائع']);
  const cur = legacyByInv.get(key) ?? { gross: 0, net: 0 };
  cur.gross += num(lr['الخام']);
  cur.net += num(lr['الصافي']); // «الصافي» القديم يطرح الأجور مسبقاً، مثل netToFarmer
  legacyByInv.set(key, cur);
}
let checked = 0, grossMismatch = 0, netMismatch = 0; let worstNet = 0;
const samples: string[] = [];
for (const [key, old] of legacyByInv) {
  const mine = byInv.get(key); if (!mine) continue;
  checked++;
  const gd = Math.abs(money(mine.gross) - money(old.gross));
  const nd = Math.abs(money(mine.net) - money(old.net));
  if (gd > 0.01) grossMismatch++;
  if (nd > 0.01) {
    netMismatch++; if (nd > worstNet) worstNet = nd;
    // نفس الخام وفرق في الصافي = أجور عُدّلت بعد آخر ترحيل في البرنامج القديم
    if (samples.length < 10) samples.push(`${key}: الجديد=${money(mine.net)} القديم=${money(old.net)}${gd <= 0.01 ? ' (نفس الخام: أجور عُدّلت بعد الترحيل)' : ''}`);
  }
}
console.log(`\nالتحقق: قورنت ${checked} فاتورة.`);
console.log(`  الخام مختلف في: ${grossMismatch}`);
console.log(`  الصافي مختلف في: ${netMismatch} (أكبر فرق ${money(worstNet)})`);
if (samples.length) console.log('  أمثلة:', samples);
console.log('\nالقاعدة:', DB_PATH);
