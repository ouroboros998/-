// مخطط قاعدة البيانات (SQLite)
export const SCHEMA_SQL = `
-- برنامج الوادي الأخضر — المخطط الجديد (SQLite)
-- كل الحسابات تُشتق من الحركات؛ النسب تُحفظ لحظة البيع على كل سطر.
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- إعدادات المحل (سجل واحد)
CREATE TABLE IF NOT EXISTS settings (
  id                INTEGER PRIMARY KEY CHECK (id = 1),
  setup_done        INTEGER NOT NULL DEFAULT 0,      -- اكتمل إعداد أول تشغيل
  shop_title        TEXT    NOT NULL DEFAULT '',
  business_type     TEXT    NOT NULL DEFAULT '',
  market_place      TEXT    NOT NULL DEFAULT '',
  phone1            TEXT    NOT NULL DEFAULT '',
  phone2            TEXT    NOT NULL DEFAULT '',
  office_phone      TEXT    NOT NULL DEFAULT '',
  fax               TEXT    NOT NULL DEFAULT '',
  tax_rate          REAL    NOT NULL DEFAULT 0.16,   -- ضريبة على العمولة
  porterage_rate    REAL    NOT NULL DEFAULT 0.01,   -- العتالة لكل عبوة
  default_commission REAL   NOT NULL DEFAULT 0.06,   -- كمسيون المزارع
  default_buyer_fee REAL    NOT NULL DEFAULT 0.02,   -- رسوم المشتري
  import_fee_rate   REAL    NOT NULL DEFAULT 0.04,   -- رسوم المستورد
  paper_size        TEXT    NOT NULL DEFAULT 'A4',   -- A4 | A5
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- المزارعون/الباعة
CREATE TABLE IF NOT EXISTS farmers (
  id              INTEGER PRIMARY KEY,         -- يطابق معرفالبائع القديم
  name            TEXT    NOT NULL,
  phone           TEXT,
  kind            TEXT    NOT NULL DEFAULT 'local',   -- local | import | farm
  commission_rate REAL   NOT NULL DEFAULT 0.06,
  seller_fee_rate REAL   NOT NULL DEFAULT 0,
  porterage       REAL    NOT NULL DEFAULT 1,          -- قيمة العتالة للعبوة (×0.01)
  farm_id         INTEGER REFERENCES farms(id),
  active          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- المشترون
CREATE TABLE IF NOT EXISTS buyers (
  id             INTEGER PRIMARY KEY,          -- يطابق معرفالمشتري القديم
  name           TEXT    NOT NULL,
  phone          TEXT,
  buyer_fee_rate REAL    NOT NULL DEFAULT 0.02,
  classification INTEGER NOT NULL DEFAULT 1,
  is_internal    INTEGER NOT NULL DEFAULT 0,   -- يُستثنى من كشف التحصيل الخارجي
  credit_limit   REAL,
  active         INTEGER NOT NULL DEFAULT 1,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- الأصناف
CREATE TABLE IF NOT EXISTS items (
  id            INTEGER PRIMARY KEY,
  name          TEXT    NOT NULL UNIQUE,
  default_mode  TEXT    NOT NULL DEFAULT 'piece',  -- piece | weight
  returnable    INTEGER NOT NULL DEFAULT 0,        -- عبوة خشب مستردة
  municipal_rate REAL   NOT NULL DEFAULT 0,        -- رسوم البلدية لكل كغم (لحاسبة المتفرقة)
  active        INTEGER NOT NULL DEFAULT 1
);

-- المزارع (التصنيف)
CREATE TABLE IF NOT EXISTS farms (
  id    INTEGER PRIMARY KEY,                    -- يطابق معرفالمزرعة القديم
  name  TEXT NOT NULL
);

-- الشحنات: دفعة بضاعة لمزارع، تحمل التثبيت ورقم السيارة
CREATE TABLE IF NOT EXISTS shipments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id    INTEGER NOT NULL REFERENCES farmers(id),
  shipment_no  INTEGER NOT NULL,
  date         TEXT    NOT NULL,
  car_no       TEXT,
  farm_id      INTEGER REFERENCES farms(id),
  closed       INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (farmer_id, shipment_no)
);

-- التثبيت: عدد العبوات الداخلة لكل صنف/شحنة
CREATE TABLE IF NOT EXISTS intake_lines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  shipment_id INTEGER NOT NULL REFERENCES shipments(id),
  item_id     INTEGER REFERENCES items(id),
  item_name   TEXT    NOT NULL,
  qty         INTEGER NOT NULL DEFAULT 0,
  date        TEXT    NOT NULL,
  car_no      TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- فواتير المزارعين (ترويسة الفاتورة)
CREATE TABLE IF NOT EXISTS invoices (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_no  INTEGER NOT NULL,
  farmer_id   INTEGER NOT NULL REFERENCES farmers(id),
  shipment_id INTEGER REFERENCES shipments(id),
  date        TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'posted',  -- draft | posted | settled
  created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE (invoice_no, farmer_id)
);

-- سطور البيع — قلب النظام، النسب محفوظة لحظة البيع
CREATE TABLE IF NOT EXISTS sale_lines (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id     INTEGER REFERENCES invoices(id),
  invoice_no     INTEGER,
  farmer_id      INTEGER NOT NULL REFERENCES farmers(id),
  shipment_no    INTEGER,
  buyer_id       INTEGER NOT NULL REFERENCES buyers(id),
  farm_id        INTEGER REFERENCES farms(id),
  item_id        INTEGER REFERENCES items(id),
  item_name      TEXT    NOT NULL,
  mode           TEXT    NOT NULL DEFAULT 'piece',  -- piece | weight | import_piece | import_weight
  qty            REAL    NOT NULL DEFAULT 0,         -- العدد (بيع بالعبوة)
  qty_info       REAL    NOT NULL DEFAULT 0,         -- العدد1 (عدد عبوات بيع الوزن)
  unloaded       REAL    NOT NULL DEFAULT 0,         -- تفريغ
  weight         REAL    NOT NULL DEFAULT 0,         -- الوزن
  price          REAL    NOT NULL DEFAULT 0,
  commission_rate REAL   NOT NULL DEFAULT 0.06,      -- لقطة
  seller_fee_rate REAL   NOT NULL DEFAULT 0,         -- لقطة
  buyer_fee_rate REAL    NOT NULL DEFAULT 0.02,      -- لقطة
  tax_rate       REAL    NOT NULL DEFAULT 0.16,      -- لقطة
  porterage      REAL    NOT NULL DEFAULT 1,         -- لقطة (قيمة العبوة)
  porterage_rate REAL    NOT NULL DEFAULT 0.01,      -- لقطة
  import_fee_rate REAL   NOT NULL DEFAULT 0,         -- لقطة (ضريبة مستورد)
  wages          REAL    NOT NULL DEFAULT 0,         -- أجور
  wages2         REAL    NOT NULL DEFAULT 0,         -- أجور1
  date           TEXT    NOT NULL,
  note           TEXT,
  created_by     INTEGER REFERENCES users(id),
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- دفعات المشترين (قبض)
CREATE TABLE IF NOT EXISTS buyer_payments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  buyer_id   INTEGER NOT NULL REFERENCES buyers(id),
  amount     REAL    NOT NULL,
  method     TEXT    NOT NULL DEFAULT 'cash',   -- cash | cheque
  ref_no     TEXT,
  date       TEXT    NOT NULL,
  note       TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- سحوبات المزارعين (سحب البائع)
CREATE TABLE IF NOT EXISTS farmer_payouts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id    INTEGER NOT NULL REFERENCES farmers(id),
  amount       REAL    NOT NULL,
  received_by  TEXT,           -- إسم المستلم
  delivered_by TEXT,           -- إسم المسلم
  date         TEXT    NOT NULL,
  note         TEXT,
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- الدعم والمسترد
CREATE TABLE IF NOT EXISTS subsidies (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  farmer_id       INTEGER REFERENCES farmers(id),
  farm_id         INTEGER REFERENCES farms(id),
  support         REAL NOT NULL DEFAULT 0,
  refund          REAL NOT NULL DEFAULT 0,
  date            TEXT NOT NULL,
  voucher_no      TEXT,
  support_receiver TEXT,
  refund_receiver TEXT,
  note            TEXT
);

-- الشيكات
CREATE TABLE IF NOT EXISTS cheques (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  number     INTEGER,
  amount     REAL NOT NULL,
  name       TEXT,
  date       TEXT NOT NULL,
  cash_date  TEXT,
  note       TEXT
);

-- المصاريف
CREATE TABLE IF NOT EXISTS expenses (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  date   TEXT NOT NULL,
  name   TEXT NOT NULL,
  amount REAL NOT NULL
);

-- المستخدمون والصلاحيات
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'entry',  -- entry | accountant | owner
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- سجل التدقيق (بديل حقول «كان»)
CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  table_name TEXT NOT NULL,
  row_id     INTEGER,
  action     TEXT NOT NULL,          -- insert | update | delete
  before_json TEXT,
  after_json  TEXT,
  user_id    INTEGER REFERENCES users(id),
  at         TEXT NOT NULL DEFAULT (datetime('now'))
);

-- إرجاع عبوات الخشب من المشترين
CREATE TABLE IF NOT EXISTS crate_returns (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  buyer_id   INTEGER NOT NULL REFERENCES buyers(id),
  item_name  TEXT,
  qty        INTEGER NOT NULL,
  date       TEXT    NOT NULL,
  note       TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- الصندوق: رأس المال، البنك، النقد، الرسوم والضريبة المدفوعة
CREATE TABLE IF NOT EXISTS cash_entries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT    NOT NULL,   -- capital | bank | cash | old_commission | fees_paid | tax_paid
  amount     REAL    NOT NULL,
  date       TEXT    NOT NULL,
  note       TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- الموظفون
CREATE TABLE IF NOT EXISTS employees (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  phone       TEXT,
  start_date  TEXT,
  base_salary REAL    NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1
);

-- حركات الموظفين: راتب مستحق، سلفة، دفعة
CREATE TABLE IF NOT EXISTS employee_entries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  kind        TEXT    NOT NULL,   -- salary | advance | payment
  amount      REAL    NOT NULL,
  date        TEXT    NOT NULL,
  note        TEXT,
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- الترحيل اليومي: اليوم المرحّل يُقفل أمام مدخل البيانات، والتعديل بعده من لوحة التعديلات فقط
CREATE TABLE IF NOT EXISTS day_closings (
  date       TEXT PRIMARY KEY,
  closed_by  INTEGER REFERENCES users(id),
  closed_at  TEXT NOT NULL DEFAULT (datetime('now')),
  summary    TEXT
);

CREATE INDEX IF NOT EXISTS idx_sale_date      ON sale_lines(date);
CREATE INDEX IF NOT EXISTS idx_sale_farmer    ON sale_lines(farmer_id, shipment_no);
CREATE INDEX IF NOT EXISTS idx_sale_buyer     ON sale_lines(buyer_id);
CREATE INDEX IF NOT EXISTS idx_sale_invoice   ON sale_lines(invoice_no, farmer_id);
CREATE INDEX IF NOT EXISTS idx_pay_buyer      ON buyer_payments(buyer_id, date);
CREATE INDEX IF NOT EXISTS idx_payout_farmer  ON farmer_payouts(farmer_id, date);
CREATE INDEX IF NOT EXISTS idx_intake_ship    ON intake_lines(shipment_id);
CREATE INDEX IF NOT EXISTS idx_crate_buyer    ON crate_returns(buyer_id);
CREATE INDEX IF NOT EXISTS idx_emp_entries    ON employee_entries(employee_id);
`;
