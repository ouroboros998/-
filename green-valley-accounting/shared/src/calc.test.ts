import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineBreakdown, gross, netToFarmer, buyerPrice, type SaleLine } from './calc.js';

const base: SaleLine = {
  qty: 0,
  qty_info: 0,
  weight: 0,
  price: 0,
  commission_rate: 0.06,
  seller_fee_rate: 0,
  buyer_fee_rate: 0.02,
  tax_rate: 0.16,
  porterage: 1,
  porterage_rate: 0.01,
  import_fee_rate: 0,
  wages: 0,
  wages2: 0,
};

// فاتورة 4591 سطر كلمنتينا: 102 عبوة × 1.9 — قيم مطابقة للبرنامج القديم
test('بيع بالعبوة — كلمنتينا 102 × 1.9', () => {
  const l: SaleLine = { ...base, qty: 102, price: 1.9 };
  const b = lineBreakdown(l);
  assert.equal(b.gross, 193.8);
  assert.equal(b.commission, 11.628);
  assert.equal(b.taxAmount, 1.86); // 11.628 × 0.16 = 1.86048 → 1.86
  assert.equal(b.porterage, 1.02); // 1 × 102 × 0.01
  assert.equal(b.netToFarmer, 179.292);
  assert.equal(b.buyerPrice, 197.676); // 193.8 × 1.02
});

// بيع بالوزن: الوزن × السعر، والعتالة على عدد العبوات (العدد1)
test('بيع بالوزن', () => {
  const l: SaleLine = { ...base, qty_info: 14, weight: 48, price: 0.45 };
  assert.equal(gross(l), 21.6);
  const b = lineBreakdown(l);
  assert.equal(b.porterage, 0.14); // 1 × 14 × 0.01
});

// مستورد: رسوم 4% تُضاف للمشتري وتُضاف للصافي
test('مستورد — رسوم 4%', () => {
  const l: SaleLine = { ...base, qty: 100, price: 2, import_fee_rate: 0.04 };
  const b = lineBreakdown(l);
  assert.equal(b.gross, 200);
  assert.equal(b.importFee, 8);
  assert.equal(b.buyerPrice, 212); // 200 + 4 (رسوم ش) + 8
  // الصافي = 200 − 12 (عمولة) − 1 (عتالة 100×0.01) − 1.92 (ضريبة) + 8
  assert.equal(b.netToFarmer, 193.08);
});

test('سطر فارغ = أصفار', () => {
  assert.equal(netToFarmer(base), 0);
  assert.equal(buyerPrice(base), 0);
});
