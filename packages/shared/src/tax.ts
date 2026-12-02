import type { TaxScheme } from './enums';
import { allocate, divRound } from './money';
import type { BillDiscount, Discount, Id, OrderLine, Paise } from './types';

/**
 * Bill calculation engine. Every value is an integer number of paise.
 *
 * Guaranteed identity (also enforced by a CHECK constraint on `orders`):
 *   grandTotal = subtotal - discount + packaging + serviceCharge
 *              + cgst + sgst + igst + vat + roundOff
 *
 * `subtotal` and `discount` are expressed net of tax, so the identity holds for
 * tax-inclusive and tax-exclusive menu prices alike.
 */

export type SupplyType = 'INTRA_STATE' | 'INTER_STATE';

/** GST rates in force since 22 September 2025. Restaurant service is 5%, or 18% in hotels charging over 7,500 a night. */
export const GST_RATES_BPS: readonly number[] = [0, 25, 300, 500, 1800, 4000];

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export interface BillLineInput {
  id: Id;
  unitPricePaise: Paise;
  quantity: number;
  packagingPerUnitPaise: Paise;
  taxRateBps: number;
  isTaxInclusive: boolean;
  discount: Discount | null;
  /** Outside GST and taxed under the state's VAT instead, as alcohol is. */
  isStateVat?: boolean;
}

export interface BillInput {
  lines: BillLineInput[];
  billDiscount: Discount | null;
  serviceChargeBps: number;
  applyPackaging: boolean;
  taxScheme: TaxScheme;
  supplyType: SupplyType;
  /** Round the payable total to the nearest whole rupee. */
  roundToWholeUnit: boolean;
  /**
   * Sold through an e-commerce operator that pays the GST under section 9(5) of
   * the CGST Act: the bill charges no GST. State VAT is unaffected.
   */
  gstPaidByOperator?: boolean;
}

export interface TaxSlab {
  /** VAT for state VAT lines on a GST bill; otherwise the bill's own scheme. */
  taxScheme: TaxScheme;
  rateBps: number;
  taxablePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  vatPaise: Paise;
}

export interface BillTotals {
  subtotalPaise: Paise;
  discountPaise: Paise;
  packagingPaise: Paise;
  serviceChargePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  vatPaise: Paise;
  roundOffPaise: Paise;
  grandTotalPaise: Paise;
  slabs: TaxSlab[];
  /** Per line amounts. `payableWeight` is used to split a bill by item. */
  lines: Array<{ id: Id; netPaise: Paise; discountPaise: Paise; payableWeight: Paise; slabIndex: number }>;
}

function discountAmount(base: Paise, discount: Discount | null): Paise {
  if (!discount) return 0;
  if (!Number.isInteger(discount.value) || discount.value < 0) {
    throw new RangeError('discount value must be a non-negative integer');
  }
  if (discount.type === 'PERCENT') {
    return divRound(base * Math.min(discount.value, 10_000), 10_000);
  }
  return Math.min(discount.value, base);
}

function assertLine(line: BillLineInput): void {
  const nonNegative = [line.unitPricePaise, line.packagingPerUnitPaise, line.taxRateBps];
  if (nonNegative.some((n) => !Number.isInteger(n) || n < 0)) {
    throw new RangeError(`line ${line.id}: prices and rates must be non-negative integers`);
  }
  if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
    throw new RangeError(`line ${line.id}: quantity must be a positive integer`);
  }
}

type TaxParts = Pick<TaxSlab, 'cgstPaise' | 'sgstPaise' | 'igstPaise' | 'vatPaise'>;

/**
 * Tax on `amount`. When `inclusive`, the tax is extracted from the amount.
 * CGST and SGST are always equal.
 */
function taxOn(
  amount: Paise, rateBps: number, inclusive: boolean, scheme: TaxScheme, supply: SupplyType,
): TaxParts {
  const parts: TaxParts = { cgstPaise: 0, sgstPaise: 0, igstPaise: 0, vatPaise: 0 };
  if (rateBps === 0 || amount === 0) return parts;
  const denominator = inclusive ? 10_000 + rateBps : 10_000;
  if (scheme === 'REGULAR_GST' && supply === 'INTRA_STATE') {
    const half = divRound(amount * rateBps, denominator * 2);
    parts.cgstPaise = half;
    parts.sgstPaise = half;
  } else if (scheme === 'REGULAR_GST') {
    parts.igstPaise = divRound(amount * rateBps, denominator);
  } else if (scheme === 'VAT') {
    parts.vatPaise = divRound(amount * rateBps, denominator);
  }
  return parts;
}

const taxSum = (p: TaxParts): Paise => p.cgstPaise + p.sgstPaise + p.igstPaise + p.vatPaise;

export function computeBill(input: BillInput): BillTotals {
  input.lines.forEach(assertLine);

  const faces = input.lines.map((l) => l.unitPricePaise * l.quantity);
  const itemDiscounts = input.lines.map((l, i) => discountAmount(faces[i]!, l.discount));
  const afterItem = faces.map((face, i) => face - itemDiscounts[i]!);
  const afterItemSum = afterItem.reduce((a, b) => a + b, 0);
  const billShares = allocate(discountAmount(afterItemSum, input.billDiscount), afterItem);
  const nets = afterItem.map((v, i) => v - billShares[i]!);

  interface RateGroup {
    taxScheme: TaxScheme;
    rateBps: number;
    excl: { face: Paise; net: Paise };
    incl: { face: Paise; net: Paise };
    packaging: Paise;
    serviceCharge: Paise;
    inclusiveTaxable: Paise;
  }
  const groups = new Map<string, RateGroup>();
  const lineGroups = input.lines.map((line, i) => {
    // An untaxed outlet collects no VAT either; a composition outlet still collects VAT on alcohol.
    const taxScheme = line.isStateVat && input.taxScheme !== 'NONE' ? 'VAT' : input.taxScheme;
    // Composition-scheme and untaxed outlets may not collect tax on the invoice.
    const rateBps = taxScheme === 'VAT' || (taxScheme === 'REGULAR_GST' && !input.gstPaidByOperator) ? line.taxRateBps : 0;
    const key = `${taxScheme}:${rateBps}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        taxScheme, rateBps, excl: { face: 0, net: 0 }, incl: { face: 0, net: 0 },
        packaging: 0, serviceCharge: 0, inclusiveTaxable: 0,
      };
      groups.set(key, group);
    }
    const bucket = line.isTaxInclusive && rateBps > 0 ? group.incl : group.excl;
    bucket.face += faces[i]!;
    bucket.net += nets[i]!;
    if (input.applyPackaging) group.packaging += line.packagingPerUnitPaise * line.quantity;
    return group;
  });
  const ordered = [...groups.values()].sort((a, b) => a.taxScheme.localeCompare(b.taxScheme) || a.rateBps - b.rateBps);

  let subtotal = 0;
  let discountedGoods = 0;
  const inclusiveTax = ordered.map((group) => {
    const parts = taxOn(group.incl.net, group.rateBps, true, group.taxScheme, input.supplyType);
    group.inclusiveTaxable = group.incl.net - taxSum(parts);
    const undiscounted = group.incl.face === group.incl.net
      ? group.inclusiveTaxable
      : Math.max(
          divRound(group.incl.face * 10_000, 10_000 + group.rateBps),
          group.inclusiveTaxable,
        );
    subtotal += group.excl.face + undiscounted;
    discountedGoods += group.excl.net + group.inclusiveTaxable;
    return parts;
  });

  const serviceCharge = divRound(discountedGoods * input.serviceChargeBps, 10_000);
  allocate(serviceCharge, ordered.map((g) => g.excl.net + g.inclusiveTaxable))
    .forEach((share, i) => { ordered[i]!.serviceCharge = share; });

  const slabs: TaxSlab[] = ordered.map((group, i) => {
    const exclusiveBase = group.excl.net + group.serviceCharge + group.packaging;
    const exclusive = taxOn(exclusiveBase, group.rateBps, false, group.taxScheme, input.supplyType);
    const inclusive = inclusiveTax[i]!;
    return {
      taxScheme: group.taxScheme,
      rateBps: group.rateBps,
      taxablePaise: exclusiveBase + group.inclusiveTaxable,
      cgstPaise: exclusive.cgstPaise + inclusive.cgstPaise,
      sgstPaise: exclusive.sgstPaise + inclusive.sgstPaise,
      igstPaise: exclusive.igstPaise + inclusive.igstPaise,
      vatPaise: exclusive.vatPaise + inclusive.vatPaise,
    };
  });

  const total = (pick: (s: TaxSlab) => number) => slabs.reduce((a, s) => a + pick(s), 0);
  const packaging = ordered.reduce((a, g) => a + g.packaging, 0);
  const cgst = total((s) => s.cgstPaise);
  const sgst = total((s) => s.sgstPaise);
  const igst = total((s) => s.igstPaise);
  const vat = total((s) => s.vatPaise);
  const discount = subtotal - discountedGoods;
  const raw = discountedGoods + packaging + serviceCharge + cgst + sgst + igst + vat;
  const grandTotal = input.roundToWholeUnit ? divRound(raw, 100) * 100 : raw;

  return {
    subtotalPaise: subtotal,
    discountPaise: discount,
    packagingPaise: packaging,
    serviceChargePaise: serviceCharge,
    cgstPaise: cgst,
    sgstPaise: sgst,
    igstPaise: igst,
    vatPaise: vat,
    roundOffPaise: grandTotal - raw,
    grandTotalPaise: grandTotal,
    slabs,
    lines: input.lines.map((line, i) => {
      const net = nets[i]!;
      const group = lineGroups[i]!;
      const rate = line.isTaxInclusive ? 0 : group.rateBps;
      const packagingShare = input.applyPackaging ? line.packagingPerUnitPaise * line.quantity : 0;
      return {
        id: line.id,
        netPaise: net,
        discountPaise: faces[i]! - net,
        payableWeight: net + divRound(net * rate, 10_000) + packagingShare,
        slabIndex: ordered.indexOf(group),
      };
    }),
  };
}

/** Bill for an order's non-cancelled lines. Packaging applies to off-premise orders only. */
export function computeOrderBill(
  lines: readonly OrderLine[],
  options: {
    billDiscount: BillDiscount | null;
    serviceChargeBps: number;
    isDineIn: boolean;
    taxScheme: TaxScheme;
    supplyType?: SupplyType;
    gstPaidByOperator?: boolean;
  },
): BillTotals {
  return computeBill({
    lines: lines
      .filter((l) => l.itemStatus !== 'CANCELLED')
      .map((l) => ({
        id: l.id,
        unitPricePaise: l.unitPricePaise,
        quantity: l.quantity,
        packagingPerUnitPaise: l.packagingPerUnitPaise,
        taxRateBps: l.gstRateBps,
        isTaxInclusive: l.isTaxInclusive,
        discount: l.discount,
        isStateVat: l.isStateVat,
      })),
    billDiscount: options.billDiscount,
    serviceChargeBps: options.isDineIn ? options.serviceChargeBps : 0,
    applyPackaging: !options.isDineIn,
    taxScheme: options.taxScheme,
    supplyType: options.supplyType ?? 'INTRA_STATE',
    roundToWholeUnit: true,
    gstPaidByOperator: options.gstPaidByOperator ?? false,
  });
}
