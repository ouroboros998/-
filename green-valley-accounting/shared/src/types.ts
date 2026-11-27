export type UserRole = 'entry' | 'accountant' | 'owner';
export type FarmerKind = 'local' | 'import' | 'farm';
export type SaleMode = 'piece' | 'weight' | 'import_piece' | 'import_weight';
export type PaymentMethod = 'cash' | 'cheque';

export interface Farmer {
  id: number;
  name: string;
  phone?: string | null;
  kind: FarmerKind;
  commission_rate: number;
  seller_fee_rate: number;
  porterage: number;
  farm_id?: number | null;
  active: number;
}

export interface Buyer {
  id: number;
  name: string;
  phone?: string | null;
  buyer_fee_rate: number;
  classification: number;
  is_internal: number;
  credit_limit?: number | null;
  active: number;
}

export interface Item {
  id: number;
  name: string;
  default_mode: 'piece' | 'weight';
  active: number;
}

export interface Settings {
  shop_title: string;
  business_type: string;
  market_place: string;
  phone1: string;
  phone2: string;
  office_phone: string;
  fax: string;
  tax_rate: number;
  porterage_rate: number;
  default_commission: number;
  default_buyer_fee: number;
  import_fee_rate: number;
}
