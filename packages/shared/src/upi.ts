import type { Paise } from './types';

/** Builds a UPI deep link (`upi://pay`) for a dynamic, amount-locked QR code. */
export function upiPaymentUri(input: {
  vpa: string; payeeName: string; amountPaise: Paise; reference: string; note?: string;
}): string {
  if (!/^[\w.\-]{2,}@[a-zA-Z][\w.\-]*$/.test(input.vpa)) throw new Error('Invalid UPI ID');
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('UPI amount must be above zero');
  }
  const params: Array<[string, string]> = [
    ['pa', input.vpa],
    ['pn', input.payeeName],
    ['am', (input.amountPaise / 100).toFixed(2)],
    ['cu', 'INR'],
    ['tr', input.reference],
  ];
  if (input.note) params.push(['tn', input.note]);
  return `upi://pay?${params
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`)
    .join('&')}`;
}
