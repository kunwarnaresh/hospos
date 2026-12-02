import type { IsoDateTime } from './types';

/** Calendar date (YYYYMMDD) of an instant in the outlet's timezone. */
export function businessDate(at: IsoDateTime, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(at));
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}${get('month')}${get('day')}`;
}

/** Indian financial year (April to March) as four digits, e.g. "2627". */
export function financialYear(at: IsoDateTime, timezone: string): string {
  const date = businessDate(at, timezone);
  const year = Number(date.slice(0, 4));
  const start = Number(date.slice(4, 6)) >= 4 ? year : year - 1;
  return `${String(start % 100).padStart(2, '0')}${String((start + 1) % 100).padStart(2, '0')}`;
}

/**
 * GST invoice numbers must be consecutive within a series, unique per financial
 * year and at most 16 characters. Each terminal owns a series so it can bill
 * offline without colliding with other terminals.
 */
export function invoiceNumber(series: string, fy: string, sequence: number): string {
  const value = `${series}/${fy}/${String(sequence).padStart(6, '0')}`;
  if (value.length > 16) throw new RangeError(`invoice number "${value}" exceeds 16 characters`);
  return value;
}

export function offlineOrderRef(deviceCode: string, date: string, sequence: number): string {
  return `${deviceCode}-${date}-${String(sequence).padStart(4, '0')}`;
}
