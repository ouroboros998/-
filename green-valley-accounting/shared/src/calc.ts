/**
 * منطق الحسابات — منقول حرفياً من «استعلام اليومية» في البرنامج القديم.
 * كل دالة صافية (pure) وقابلة للاختبار. NZ = التعامل مع القيم الفارغة كصفر.
 */

export const nz = (v: number | null | undefined): number =>
  v === null || v === undefined || Number.isNaN(v) ? 0 : v;

/** تقريب مالي إلى 3 منازل (الدينار = 1000 فلس) */
export const money = (v: number): number => Math.round((v + Number.EPSILON) * 1000) / 1000;

export interface SaleLine {
  qty: number;          // العدد (بيع بالعبوة)
  qty_info: number;     // العدد1 (عدد عبوات بيع الوزن، للعتالة)
  weight: number;       // الوزن (كغم)
  price: number;        // السعر
  commission_rate: number; // كمسيون المزارع
  seller_fee_rate: number; // رسوم بائع
  buyer_fee_rate: number;  // رسوم ش (المشتري)
  tax_rate: number;        // الضريبة على العمولة (0.16)
  porterage: number;       // قيمة العتالة للعبوة
  porterage_rate: number;  // 0.01
  import_fee_rate: number; // ضريبة مستورد (رسوم المستورد)
  wages: number;           // أجور
  wages2: number;          // أجور1
}

/** الخام = العدد×السعر + الوزن×السعر */
export function gross(l: Pick<SaleLine, 'qty' | 'weight' | 'price'>): number {
  return nz(l.qty) * nz(l.price) + nz(l.weight) * nz(l.price);
}

/** العمولة = الخام × كمسيون المزارع */
export function commission(l: SaleLine): number {
  return gross(l) * nz(l.commission_rate);
}

/** رسوم البائع = الخام × رسوم بائع */
export function sellerFee(l: SaleLine): number {
  return gross(l) * nz(l.seller_fee_rate);
}

/** العتالة = قيمة العبوة × (العدد + العدد1) × 0.01 */
export function porterage(l: SaleLine): number {
  return (nz(l.porterage) * nz(l.qty) + nz(l.porterage) * nz(l.qty_info)) * nz(l.porterage_rate);
}

/** مقدار الضريبة = العمولة × نسبة الضريبة */
export function taxAmount(l: SaleLine): number {
  return commission(l) * nz(l.tax_rate);
}

/** رسوم المستورد = الخام × ضريبة مستورد */
export function importFee(l: SaleLine): number {
  return gross(l) * nz(l.import_fee_rate);
}

/** رسوم المشتري = الخام × رسوم ش */
export function buyerFee(l: SaleLine): number {
  return gross(l) * nz(l.buyer_fee_rate);
}

/**
 * الصافي للمزارع =
 * الخام − العمولة − رسوم البائع − العتالة − أجور − أجور1 − مقدار الضريبة + رسوم المستورد
 */
export function netToFarmer(l: SaleLine): number {
  return (
    gross(l) -
    commission(l) -
    sellerFee(l) -
    porterage(l) -
    nz(l.wages) -
    nz(l.wages2) -
    taxAmount(l) +
    importFee(l)
  );
}

/** ثمن المشتري = الخام + رسوم المشتري + رسوم المستورد */
export function buyerPrice(l: SaleLine): number {
  return gross(l) + buyerFee(l) + importFee(l);
}

/** كل القيم المشتقة لسطر واحد */
export function lineBreakdown(l: SaleLine) {
  const g = gross(l);
  const com = g * nz(l.commission_rate);
  const sf = g * nz(l.seller_fee_rate);
  const port = (nz(l.porterage) * nz(l.qty) + nz(l.porterage) * nz(l.qty_info)) * nz(l.porterage_rate);
  const tax = com * nz(l.tax_rate);
  const imp = g * nz(l.import_fee_rate);
  const bf = g * nz(l.buyer_fee_rate);
  return {
    gross: money(g),
    commission: money(com),
    sellerFee: money(sf),
    porterage: money(port),
    taxAmount: money(tax),
    importFee: money(imp),
    buyerFee: money(bf),
    netToFarmer: money(g - com - sf - port - nz(l.wages) - nz(l.wages2) - tax + imp),
    buyerPrice: money(g + bf + imp),
  };
}

/** مديونية المشتري = Σ ثمن المشتري − Σ المقبوض */
export function buyerDebt(lines: SaleLine[], paid: number): number {
  const total = lines.reduce((s, l) => s + buyerPrice(l), 0);
  return money(total - nz(paid));
}

/** استحقاق المزارع = Σ الصافي − Σ السحوبات */
export function farmerEntitlement(lines: SaleLine[], withdrawn: number): number {
  const total = lines.reduce((s, l) => s + netToFarmer(l), 0);
  return money(total - nz(withdrawn));
}
