import type { SaleLine } from '@gv/shared';

/** يحوّل سطر البيع المخزّن إلى شكل الحساب (النسب محفوظة على السطر) */
export function toSaleLine(r: Record<string, unknown>): SaleLine {
  const n = (k: string) => Number(r[k] ?? 0);
  return {
    qty: n('qty'),
    qty_info: n('qty_info'),
    weight: n('weight'),
    price: n('price'),
    commission_rate: n('commission_rate'),
    seller_fee_rate: n('seller_fee_rate'),
    buyer_fee_rate: n('buyer_fee_rate'),
    tax_rate: n('tax_rate'),
    porterage: n('porterage'),
    porterage_rate: n('porterage_rate'),
    import_fee_rate: n('import_fee_rate'),
    wages: n('wages'),
    wages2: n('wages2'),
  };
}
