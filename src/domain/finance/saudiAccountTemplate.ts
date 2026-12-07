/** Suggested codes and names. The accountant can edit every field before saving. */
export const saudiAccountTemplate = [
  { account_code: '1000', account_name: 'Assets', account_name_ar: 'الأصول', account_type: 'asset', is_posting: false },
  { account_code: '2000', account_name: 'Liabilities', account_name_ar: 'الالتزامات', account_type: 'liability', is_posting: false },
  { account_code: '3000', account_name: 'Equity', account_name_ar: 'حقوق الملكية', account_type: 'equity', is_posting: false },
  { account_code: '4000', account_name: 'Revenue', account_name_ar: 'الإيرادات', account_type: 'revenue', is_posting: false },
  { account_code: '5000', account_name: 'Expenses', account_name_ar: 'المصروفات', account_type: 'expense', is_posting: false },
  { account_code: 'ERPX-POS-CASH', account_name: 'Cash on hand', account_name_ar: 'النقد في الصندوق', account_type: 'asset', is_posting: true },
  { account_code: 'ERPX-POS-CARD', account_name: 'Card and bank clearing', account_name_ar: 'تسوية البطاقات والبنك', account_type: 'asset', is_posting: true },
  { account_code: 'ERPX-AR', account_name: 'Trade receivables', account_name_ar: 'ذمم العملاء', account_type: 'asset', is_posting: true },
  { account_code: 'ERPX-POS-STOCK', account_name: 'Inventory', account_name_ar: 'المخزون', account_type: 'asset', is_posting: true },
  { account_code: 'ERPX-GRN-CLEARING', account_name: 'Goods receipts clearing', account_name_ar: 'تسوية استلام البضاعة', account_type: 'liability', is_posting: true },
  { account_code: 'ERPX-POS-VAT', account_name: 'Output VAT payable', account_name_ar: 'ضريبة المخرجات المستحقة', account_type: 'liability', is_posting: true },
  { account_code: 'ERPX-POS-SALES', account_name: 'Sales revenue', account_name_ar: 'إيراد المبيعات', account_type: 'revenue', is_posting: true },
  { account_code: 'ERPX-POS-COGS', account_name: 'Cost of goods sold', account_name_ar: 'تكلفة البضاعة المباعة', account_type: 'expense', is_posting: true },
] as const;
