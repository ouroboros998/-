import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountInWords, numberToArabicWords } from './words.js';

test('مثال الفاتورة المطبوعة 103.27', () => {
  assert.equal(amountInWords(103.27), 'فقط مائة وثلاثة دنانير أردنية وسبعة وعشرون قرشاً لا غير');
});
test('أعداد مختلفة', () => {
  assert.equal(numberToArabicWords(21), 'واحد وعشرون');
  assert.equal(numberToArabicWords(1250), 'ألف ومائتان وخمسون');
  assert.equal(numberToArabicWords(3000), 'ثلاثة آلاف');
  assert.equal(numberToArabicWords(25000), 'خمسة وعشرون ألفاً');
  assert.equal(numberToArabicWords(2_000_000), 'مليونان');
});
test('صيغ الدينار', () => {
  assert.equal(amountInWords(1), 'فقط دينار أردني لا غير');
  assert.equal(amountInWords(2), 'فقط ديناران أردنيان لا غير');
  assert.equal(amountInWords(15), 'فقط خمسة عشر ديناراً أردنياً لا غير');
  assert.equal(amountInWords(100), 'فقط مائة دينار أردني لا غير');
  assert.equal(amountInWords(0.5), 'فقط خمسون قرشاً لا غير');
});
