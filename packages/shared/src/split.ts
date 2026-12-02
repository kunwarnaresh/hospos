import { allocate } from './money';
import type { Id, Paise } from './types';

export function splitEqually(totalPaise: Paise, guests: number): Paise[] {
  if (!Number.isInteger(guests) || guests < 1) throw new RangeError('guests must be >= 1');
  return allocate(totalPaise, Array.from({ length: guests }, () => 1));
}

/**
 * Splits the payable total by item ownership. Every line must belong to exactly
 * one split; service charge and rounding follow each split's share of the goods.
 */
export function splitByItems(
  totalPaise: Paise,
  lines: ReadonlyArray<{ id: Id; payableWeight: Paise }>,
  assignment: Readonly<Record<Id, number>>,
  splitCount: number,
): Paise[] {
  if (!Number.isInteger(splitCount) || splitCount < 1) throw new RangeError('splitCount must be >= 1');
  const weights = Array.from({ length: splitCount }, () => 0);
  for (const line of lines) {
    const owner = assignment[line.id];
    if (owner === undefined || !Number.isInteger(owner) || owner < 0 || owner >= splitCount) {
      throw new RangeError(`line ${line.id} is not assigned to a split`);
    }
    weights[owner]! += line.payableWeight;
  }
  return allocate(totalPaise, weights);
}

/** Custom amounts are valid only when positive and summing exactly to the total. */
export function validateCustomSplit(totalPaise: Paise, amounts: readonly Paise[]): string | null {
  if (amounts.length === 0) return 'Add at least one split.';
  if (amounts.some((a) => !Number.isInteger(a) || a <= 0)) return 'Each split needs an amount above zero.';
  const difference = totalPaise - amounts.reduce((a, b) => a + b, 0);
  if (difference > 0) return `${(difference / 100).toFixed(2)} still unassigned.`;
  if (difference < 0) return `Splits exceed the bill by ${(-difference / 100).toFixed(2)}.`;
  return null;
}
