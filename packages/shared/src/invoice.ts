import type { OrderSource } from './enums';
import type { Paise } from './types';

/** GST state and union territory codes: the first two digits of a GSTIN. */
export const GST_STATE_CODES: Readonly<Record<string, string>> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
  '97': 'Other Territory',
};

const squash = (name: string) => name.toLowerCase().replaceAll('&', 'and').replace(/[^a-z]/g, '');
const ALIASES: Record<string, string> = {
  orissa: '21', pondicherry: '34', newdelhi: '07', nctofdelhi: '07', jandk: '01', jammuandkashmir: '01',
  daman: '26', damananddiu: '26', dadraandnagarhaveli: '26', andamanandnicobar: '35', uttaranchal: '05',
};
const BY_NAME = new Map(Object.entries(GST_STATE_CODES).map(([code, name]) => [squash(name), code]));

/** GST code of a state written by name, such as "Karnataka" -> "29"; null if unknown. */
export function gstStateCode(stateName: string): string | null {
  const key = squash(stateName);
  return BY_NAME.get(key) ?? ALIASES[key] ?? null;
}

/** "Karnataka (29)", from a GSTIN when there is one, else from the state's name. */
export function stateWithCode(stateName: string, gstin?: string | null): string {
  const code = gstin && /^\d{2}/.test(gstin) ? gstin.slice(0, 2) : gstStateCode(stateName);
  const name = (code && GST_STATE_CODES[code]) || stateName;
  return code ? `${name} (${code})` : name;
}

/**
 * Restaurant service sold through an e-commerce operator (Swiggy, Zomato, ONDC,
 * magicpin) is taxed under section 9(5) of the CGST Act: the operator pays the
 * GST, and the restaurant must not charge it.
 */
export const ECO_SOURCES: Readonly<Partial<Record<OrderSource, string>>> = {
  ZOMATO: 'Zomato', SWIGGY: 'Swiggy', ONDC: 'ONDC', MAGICPIN: 'magicpin',
};

export const isEcoOrder = (source: OrderSource): boolean => source in ECO_SOURCES;

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven',
  'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!;
  const unit = n % 10;
  return unit ? `${TENS[Math.floor(n / 10)]}-${ONES[unit]}` : TENS[Math.floor(n / 10)]!;
}

/** Whole number in words using the Indian system (thousand, lakh, crore). */
export function numberInWords(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('expected a non-negative integer');
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  if (crore) parts.push(`${numberInWords(crore)} Crore`);
  let rest = n % 10_000_000;
  for (const [size, name] of [[100_000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as const) {
    const count = Math.floor(rest / size);
    if (count) parts.push(`${belowHundred(count)} ${name}`);
    rest %= size;
  }
  if (rest) parts.push(belowHundred(rest));
  return parts.join(' ');
}

/** "Rupees Two Hundred Ninety-Four and Fifty Paise Only", as printed on Indian invoices. */
export function amountInWords(paise: Paise): string {
  const sign = paise < 0 ? 'Minus ' : '';
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  return `${sign}Rupees ${numberInWords(rupees)}${rest ? ` and ${belowHundred(rest)} Paise` : ''} Only`;
}
