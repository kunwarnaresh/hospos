import { describe, expect, it } from 'vitest';
import { amountInWords, computeBill, gstStateCode, isEcoOrder, numberInWords, stateWithCode } from '../src';

describe('amount in words', () => {
  it('uses the Indian number system', () => {
    expect(numberInWords(0)).toBe('Zero');
    expect(numberInWords(294)).toBe('Two Hundred Ninety-Four');
    expect(numberInWords(1_05_011)).toBe('One Lakh Five Thousand Eleven');
    expect(numberInWords(12_34_56_789)).toBe('Twelve Crore Thirty-Four Lakh Fifty-Six Thousand Seven Hundred Eighty-Nine');
  });

  it('writes rupees and paise as printed on an invoice', () => {
    expect(amountInWords(29_400)).toBe('Rupees Two Hundred Ninety-Four Only');
    expect(amountInWords(51_030)).toBe('Rupees Five Hundred Ten and Thirty Paise Only');
    expect(amountInWords(-500)).toBe('Minus Rupees Five Only');
  });
});

describe('GST state codes', () => {
  it('finds a state by name or GSTIN', () => {
    expect(gstStateCode('Karnataka')).toBe('29');
    expect(gstStateCode('tamil nadu')).toBe('33');
    expect(gstStateCode('Orissa')).toBe('21');
    expect(gstStateCode('Atlantis')).toBeNull();
    expect(stateWithCode('Karnataka')).toBe('Karnataka (29)');
    expect(stateWithCode('', '27ABCDE1234F1Z5')).toBe('Maharashtra (27)');
    expect(stateWithCode('Atlantis')).toBe('Atlantis');
  });
});

describe('section 9(5): GST paid by the e-commerce operator', () => {
  const base = {
    billDiscount: null, serviceChargeBps: 0, applyPackaging: true, taxScheme: 'REGULAR_GST' as const,
    supplyType: 'INTRA_STATE' as const, roundToWholeUnit: true,
  };
  const food = { id: 'f', unitPricePaise: 10_000, quantity: 1, packagingPerUnitPaise: 1000, taxRateBps: 500, isTaxInclusive: false, discount: null };

  it('charges no GST on Swiggy and Zomato orders but keeps state VAT', () => {
    expect(isEcoOrder('ZOMATO')).toBe(true);
    expect(isEcoOrder('TAKEAWAY')).toBe(false);
    const t = computeBill({ ...base, gstPaidByOperator: true, lines: [food, { ...food, id: 'w', isStateVat: true, packagingPerUnitPaise: 0 }] });
    expect([t.cgstPaise, t.sgstPaise, t.vatPaise, t.grandTotalPaise]).toEqual([0, 0, 500, 21_500]);
    expect(computeBill({ ...base, lines: [food] }).cgstPaise).toBe(275);
  });
});
