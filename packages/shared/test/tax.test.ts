import { describe, expect, it } from 'vitest';
import {
  allocate, computeBill, splitByItems, splitEqually, validateCustomSplit,
  type BillInput, type BillLineInput, type Discount, type SupplyType, type TaxScheme,
} from '../src';

const line = (over: Partial<BillLineInput> = {}): BillLineInput => ({
  id: 'a', unitPricePaise: 10_000, quantity: 1, packagingPerUnitPaise: 0,
  taxRateBps: 500, isTaxInclusive: false, discount: null, ...over,
});

const bill = (over: Partial<BillInput> = {}): BillInput => ({
  lines: [line()], billDiscount: null, serviceChargeBps: 0, applyPackaging: false,
  taxScheme: 'REGULAR_GST', supplyType: 'INTRA_STATE', roundToWholeUnit: true, ...over,
});

describe('hand-checked bills', () => {
  it('splits 5% GST equally into CGST and SGST', () => {
    const t = computeBill(bill());
    expect([t.cgstPaise, t.sgstPaise, t.grandTotalPaise, t.roundOffPaise]).toEqual([250, 250, 10_500, 0]);
  });

  it('taxes alcohol under state VAT on a GST bill, in its own slab', () => {
    // Food 100.00 at 5% GST; whisky 200.00 at 5% VAT (the same rate must not merge the slabs).
    const t = computeBill(bill({ lines: [line(), line({ id: 'w', unitPricePaise: 20_000, isStateVat: true })] }));
    expect([t.cgstPaise, t.sgstPaise, t.vatPaise, t.grandTotalPaise]).toEqual([250, 250, 1000, 31_500]);
    expect(t.slabs.map((s) => [s.taxScheme, s.rateBps, s.taxablePaise])).toEqual([['REGULAR_GST', 500, 10_000], ['VAT', 500, 20_000]]);
    expect(t.lines.map((l) => l.slabIndex)).toEqual([0, 1]);
    // An outlet with no tax registration collects neither.
    expect(computeBill(bill({ lines: [line({ isStateVat: true })], taxScheme: 'NONE' })).grandTotalPaise).toBe(10_000);
  });

  it('extracts tax from an inclusive price without changing the payable amount', () => {
    const t = computeBill(bill({ lines: [line({ unitPricePaise: 10_500, isTaxInclusive: true })] }));
    expect([t.subtotalPaise, t.cgstPaise, t.sgstPaise, t.grandTotalPaise]).toEqual([10_000, 250, 250, 10_500]);
    expect(t.discountPaise).toBe(0);
  });

  it('applies item discount, then bill discount, service charge and tax in order', () => {
    // 2 x 200.00 less 10% = 360.00; less flat 60.00 = 300.00; SC 10% = 30.00;
    // tax 5% on 330.00 = 16.50 (8.25 + 8.25); 346.50 rounds to 347.00.
    const t = computeBill(bill({
      lines: [line({ unitPricePaise: 20_000, quantity: 2, discount: { type: 'PERCENT', value: 1000 } })],
      billDiscount: { type: 'FLAT', value: 6000 },
      serviceChargeBps: 1000,
    }));
    expect(t).toMatchObject({
      subtotalPaise: 40_000, discountPaise: 10_000, serviceChargePaise: 3000,
      cgstPaise: 825, sgstPaise: 825, roundOffPaise: 50, grandTotalPaise: 34_700,
    });
  });

  it('taxes packaging at the rate of the item it packs', () => {
    const t = computeBill(bill({ lines: [line({ packagingPerUnitPaise: 1000, taxRateBps: 1800 })], applyPackaging: true }));
    expect([t.packagingPaise, t.cgstPaise, t.sgstPaise, t.grandTotalPaise]).toEqual([1000, 990, 990, 13_000]);
  });

  it('charges IGST for inter-state supply', () => {
    const t = computeBill(bill({ supplyType: 'INTER_STATE' }));
    expect([t.igstPaise, t.cgstPaise, t.sgstPaise]).toEqual([500, 0, 0]);
  });

  it.each(['COMPOSITION_GST', 'NONE'] as const)('collects no tax under %s', (taxScheme) => {
    const t = computeBill(bill({ taxScheme }));
    expect([t.cgstPaise + t.sgstPaise + t.igstPaise + t.vatPaise, t.grandTotalPaise]).toEqual([0, 10_000]);
  });

  it('records VAT separately', () => {
    expect(computeBill(bill({ taxScheme: 'VAT' })).vatPaise).toBe(500);
  });

  it('never lets a discount exceed the line', () => {
    const t = computeBill(bill({ billDiscount: { type: 'FLAT', value: 999_999 } }));
    expect(t.grandTotalPaise).toBe(0);
  });

  it('rejects invalid quantities', () => {
    expect(() => computeBill(bill({ lines: [line({ quantity: 0 })] }))).toThrow(RangeError);
  });
});

describe('financial audit matrix', () => {
  const carts: BillLineInput[][] = [
    [line({ unitPricePaise: 9999, quantity: 3 })],
    [line({ id: 'a', unitPricePaise: 24_900 }), line({ id: 'b', unitPricePaise: 6500, quantity: 4, taxRateBps: 1800 })],
    [
      line({ id: 'a', unitPricePaise: 33_333, quantity: 2, isTaxInclusive: true, packagingPerUnitPaise: 1500 }),
      line({ id: 'b', unitPricePaise: 101, quantity: 7, taxRateBps: 1200 }),
      line({ id: 'c', unitPricePaise: 4500, taxRateBps: 0, discount: { type: 'FLAT', value: 333 } }),
    ],
  ];
  const discounts: Array<Discount | null> = [null, { type: 'PERCENT', value: 1250 }, { type: 'FLAT', value: 777 }];
  const charges = [0, 750, 1000];
  const modes: Array<[TaxScheme, SupplyType]> = [
    ['REGULAR_GST', 'INTRA_STATE'], ['REGULAR_GST', 'INTER_STATE'], ['COMPOSITION_GST', 'INTRA_STATE'], ['VAT', 'INTRA_STATE'],
  ];
  const cases = carts.flatMap((lines, cart) =>
    discounts.flatMap((billDiscount, d) =>
      charges.flatMap((serviceChargeBps) =>
        modes.flatMap(([taxScheme, supplyType]) =>
          [false, true].map((applyPackaging) => ({
            name: `cart${cart} disc${d} sc${serviceChargeBps} ${taxScheme}/${supplyType} pack=${applyPackaging}`,
            input: bill({ lines, billDiscount, serviceChargeBps, taxScheme, supplyType, applyPackaging }),
          }))))));

  it('covers well over 50 parameterised cases', () => expect(cases.length).toBeGreaterThanOrEqual(200));

  it.each(cases)('$name reconciles to the paisa', ({ input }) => {
    const t = computeBill(input);
    expect(t.subtotalPaise - t.discountPaise + t.packagingPaise + t.serviceChargePaise +
      t.cgstPaise + t.sgstPaise + t.igstPaise + t.vatPaise + t.roundOffPaise).toBe(t.grandTotalPaise);
    expect(t.cgstPaise).toBe(t.sgstPaise);
    expect(t.discountPaise).toBeGreaterThanOrEqual(0);
    expect(t.grandTotalPaise % 100).toBe(0);
    expect(Math.abs(t.roundOffPaise)).toBeLessThanOrEqual(50);
    Object.values(t).filter((v) => typeof v === 'number').forEach((v) => expect(Number.isInteger(v)).toBe(true));

    for (const guests of [1, 3, 7]) {
      expect(splitEqually(t.grandTotalPaise, guests).reduce((a, b) => a + b, 0)).toBe(t.grandTotalPaise);
    }
    const assignment = Object.fromEntries(t.lines.map((l, i) => [l.id, i % 2]));
    const byItem = splitByItems(t.grandTotalPaise, t.lines, assignment, 2);
    expect(byItem.reduce((a, b) => a + b, 0)).toBe(t.grandTotalPaise);
  });
});

describe('allocation and splits', () => {
  it('hands leftover paise to the largest remainders', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(0, [0, 0])).toEqual([0, 0]);
  });

  it('refuses unassigned lines', () => {
    expect(() => splitByItems(100, [{ id: 'a', payableWeight: 100 }], {}, 2)).toThrow(/not assigned/);
  });

  it('validates custom splits', () => {
    expect(validateCustomSplit(1000, [400, 600])).toBeNull();
    expect(validateCustomSplit(1000, [400])).toMatch(/unassigned/);
    expect(validateCustomSplit(1000, [700, 600])).toMatch(/exceed/);
    expect(validateCustomSplit(1000, [1000, 0])).toMatch(/above zero/);
  });
});
