/**
 * Money display ([S09] §8): USD by default; another currency only with a user-provided manual rate
 * (no network FX in v1). `undefined` (unknown price) shows as `—`.
 */
export interface CurrencySetting {
  code: string;
  rate?: number;
}

export function formatCost(
  usd: number | undefined,
  currency: CurrencySetting = { code: 'USD' },
  locale = 'en-US',
): string {
  if (usd === undefined) return '—';
  const useRate = currency.code !== 'USD' && currency.rate !== undefined;
  const code = useRate ? currency.code : 'USD';
  const amount = useRate ? usd * (currency.rate as number) : usd;
  const small = Math.abs(amount) > 0 && Math.abs(amount) < 1;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: code,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 2,
    maximumFractionDigits: small ? 4 : 2,
  }).format(amount);
}
