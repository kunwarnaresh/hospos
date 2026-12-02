import type { Paise } from './types';

/** Integer division rounding half up. Both operands must be non-negative integers. */
export function divRound(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || numerator < 0) {
    throw new RangeError(`divRound numerator must be a non-negative safe integer, got ${numerator}`);
  }
  if (!Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new RangeError(`divRound denominator must be a positive safe integer, got ${denominator}`);
  }
  const quotient = Math.floor(numerator / denominator);
  const remainder = numerator - quotient * denominator;
  return remainder * 2 >= denominator ? quotient + 1 : quotient;
}

/**
 * Splits `total` across `weights` so the parts always sum to `total` exactly
 * (largest remainder method; ties go to the earliest index).
 */
export function allocate(total: Paise, weights: readonly number[]): Paise[] {
  if (!Number.isSafeInteger(total) || total < 0) throw new RangeError('total must be >= 0');
  if (weights.some((w) => !Number.isSafeInteger(w) || w < 0)) {
    throw new RangeError('weights must be non-negative integers');
  }
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum === 0) {
    if (total !== 0) throw new RangeError('cannot allocate a non-zero total across zero weight');
    return weights.map(() => 0);
  }
  // BigInt keeps total * weight exact for very large bills.
  const t = BigInt(total);
  const s = BigInt(weightSum);
  const parts = weights.map((w, index) => {
    const product = t * BigInt(w);
    return { index, base: Number(product / s), remainder: product % s };
  });
  let leftover = total - parts.reduce((a, p) => a + p.base, 0);
  const byRemainder = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const part of byRemainder) {
    if (leftover === 0) break;
    part.base += 1;
    leftover -= 1;
  }
  return parts.map((p) => p.base);
}

export function formatMoney(paise: Paise, currency = 'INR'): string {
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const fraction = paise % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency, minimumFractionDigits: fraction, maximumFractionDigits: 2,
  }).format(paise / 100);
}

/** Parses user input such as "125", "125.5" or "125.50" into paise; null if invalid. */
export function parseMoney(input: string): Paise | null {
  const match = /^\s*(\d{1,9})(?:\.(\d{1,2}))?\s*$/.exec(input);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
