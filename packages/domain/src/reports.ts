// Sales figures for filing GST returns (GSTR-1, GSTR-3B, CMP-08) and state VAT returns.
import { allocate, businessDate, isEcoOrder, type Paise, type TaxSlab } from '@hospos/shared';
import type { PosData } from './domain';
import type { DateRange, Report, ReportColumn } from './salesReports';
import { orderTotals } from './selectors';

export interface TaxAmounts {
  taxablePaise: Paise; cgstPaise: Paise; sgstPaise: Paise; igstPaise: Paise; vatPaise: Paise;
}
/** ECO: sold through Swiggy, Zomato and the like, whose operator pays the GST (section 9(5)). */
export interface RateRow extends TaxAmounts { tax: 'GST' | 'VAT'; sale: 'B2B' | 'B2C' | 'ECO'; rateBps: number }
export interface HsnRow extends TaxAmounts { hsnCode: string; rateBps: number; quantity: number }
export interface B2bRow extends TaxAmounts {
  invoiceNumber: string; date: string; gstin: string; name: string; rateBps: number; invoicePaise: Paise;
}
export interface SeriesRow { series: string; from: string; to: string; issued: number; cancelled: number }

export interface TaxReport {
  rates: RateRow[];
  /** GST sales only: VAT sales are outside GST. */
  hsn: HsnRow[];
  b2b: B2bRow[];
  series: SeriesRow[];
  invoicePaise: Paise;
  roundOffPaise: Paise;
}

const FIELDS = ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise', 'vatPaise'] as const;
const zero = (): TaxAmounts => ({ taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, vatPaise: 0 });

function addTo<T extends TaxAmounts>(rows: Map<string, T>, key: string, make: () => T, amounts: TaxAmounts) {
  const row = rows.get(key) ?? make();
  for (const f of FIELDS) row[f] += amounts[f];
  rows.set(key, row);
}

/** Invoices printed from `from` to `to` (YYYYMMDD, inclusive) in the outlet's time zone. */
export function taxReport(d: PosData, from: string, to: string): TaxReport {
  const day = (at: string) => businessDate(at, d.outlet.timezone);
  const rates = new Map<string, RateRow>();
  const hsn = new Map<string, HsnRow>();
  const b2b: B2bRow[] = [];
  const series = new Map<string, SeriesRow>();
  let invoicePaise = 0;
  let roundOffPaise = 0;

  const count = (invoiceNumber: string, cancelled: boolean) => {
    const name = invoiceNumber.slice(0, invoiceNumber.lastIndexOf('/'));
    const row = series.get(name) ?? { series: name, from: invoiceNumber, to: invoiceNumber, issued: 0, cancelled: 0 };
    if (invoiceNumber < row.from) row.from = invoiceNumber;
    if (invoiceNumber > row.to) row.to = invoiceNumber;
    row.issued += 1;
    if (cancelled) row.cancelled += 1;
    series.set(name, row);
  };

  for (const order of Object.values(d.orders)) {
    if (!order.invoiceNumber) continue;
    // A bill reopened and then cancelled used up its number: returns list it as cancelled.
    if (order.status === 'CANCELLED') {
      const at = day(order.createdAt);
      if (at >= from && at <= to) count(order.invoiceNumber, true);
      continue;
    }
    if ((order.status !== 'BILLED' && order.status !== 'PAID') || !order.billedAt) continue;
    const date = day(order.billedAt);
    if (date < from || date > to) continue;

    count(order.invoiceNumber, false);
    const totals = orderTotals(d, order.id);
    invoicePaise += totals.grandTotalPaise;
    roundOffPaise += totals.roundOffPaise;
    const sale = order.buyer ? 'B2B' : isEcoOrder(order.orderSource) ? 'ECO' : 'B2C';
    totals.slabs.forEach((slab: TaxSlab, index) => {
      const tax = slab.taxScheme === 'VAT' ? 'VAT' : 'GST';
      addTo(rates, `${tax}:${sale}:${slab.rateBps}`, () => ({ tax, sale, rateBps: slab.rateBps, ...zero() }), slab);
      if (tax === 'VAT') return;
      if (order.buyer) {
        b2b.push({
          invoiceNumber: order.invoiceNumber!, date, gstin: order.buyer.gstin, name: order.buyer.name,
          rateBps: slab.rateBps, invoicePaise: totals.grandTotalPaise,
          ...Object.fromEntries(FIELDS.map((f) => [f, slab[f]])) as unknown as TaxAmounts,
        });
      }
      // The slab's tax is shared between its HSN codes by what each line costs the guest.
      const lines = totals.lines.filter((l) => l.slabIndex === index);
      const codes = lines.map((l) => d.lines[l.id]!);
      const shares = FIELDS.map((f) => allocate(slab[f], lines.map((l) => l.payableWeight)));
      codes.forEach((line, i) => {
        const key = `${line.hsnCode}:${slab.rateBps}`;
        const amounts = Object.fromEntries(FIELDS.map((f, j) => [f, shares[j]![i]!])) as unknown as TaxAmounts;
        addTo(hsn, key, () => ({ hsnCode: line.hsnCode, rateBps: slab.rateBps, quantity: 0, ...zero() }), amounts);
        hsn.get(key)!.quantity += line.quantity;
      });
    });
  }

  return {
    rates: [...rates.values()].sort((a, b) => a.tax.localeCompare(b.tax) || a.sale.localeCompare(b.sale) || a.rateBps - b.rateBps),
    hsn: [...hsn.values()].sort((a, b) => a.hsnCode.localeCompare(b.hsnCode) || a.rateBps - b.rateBps),
    b2b: b2b.sort((a, b) => a.invoiceNumber.localeCompare(b.invoiceNumber) || a.rateBps - b.rateBps),
    series: [...series.values()].sort((a, b) => a.series.localeCompare(b.series)),
    invoicePaise,
    roundOffPaise,
  };
}

const money = (key: string, header: string, sum = true): ReportColumn => ({ key, header, kind: 'money', sum });
const word = (key: string, header: string): ReportColumn => ({ key, header, kind: 'text' });
const count = (key: string, header: string): ReportColumn => ({ key, header, kind: 'number', sum: true });
const RATE: ReportColumn = { key: 'rate', header: 'Rate', kind: 'percent' };
const GST_TAX = [money('taxable', 'Taxable value'), money('cgst', 'CGST'), money('sgst', 'SGST'), money('igst', 'IGST')];
const taxCells = (r: TaxAmounts) => ({ taxable: r.taxablePaise, cgst: r.cgstPaise, sgst: r.sgstPaise, igst: r.igstPaise, vat: r.vatPaise });
// The GST portal writes dates as DD-MM-YYYY.
const portalDate = (day: string) => `${day.slice(6)}-${day.slice(4, 6)}-${day.slice(0, 4)}`;

/** The tax report as entries of the Reports screen. */
export function gstReports(d: PosData, range: DateRange): Report[] {
  const r = taxReport(d, range.from, range.to);
  const group = 'GST returns';
  return [
    {
      id: 'gst-rates', group, title: 'Sales by tax rate',
      hint: 'For GSTR-3B and the B2C part of GSTR-1 (B2CS). ECO rows are Swiggy, Zomato and similar orders whose GST the operator pays under section 9(5): GSTR-3B table 3.1.1(ii) and GSTR-1 table 14. VAT rows are alcohol, filed with the state VAT return. Composition outlets show their turnover for CMP-08.',
      columns: [word('tax', 'Tax'), word('sale', 'Sale'), RATE, ...GST_TAX, money('vat', 'VAT')],
      rows: r.rates.map((x) => ({ tax: x.tax, sale: x.sale, rate: x.rateBps / 100, ...taxCells(x) })),
    },
    {
      id: 'gst-hsn', group, title: 'HSN summary',
      hint: 'GSTR-1 table 12. GST sales only; tax is shared between codes by line value, so it adds up to the rate totals exactly.',
      columns: [word('hsn', 'HSN/SAC'), RATE, count('quantity', 'Quantity'), ...GST_TAX],
      rows: r.hsn.map((x) => ({ hsn: x.hsnCode, rate: x.rateBps / 100, quantity: x.quantity, ...taxCells(x) })),
    },
    {
      id: 'gst-b2b', group, title: 'B2B invoices',
      hint: 'GSTR-1 B2B: one row per invoice and rate, for customers with a GSTIN.',
      columns: [word('invoice', 'Invoice'), word('date', 'Date'), word('gstin', 'Buyer GSTIN'), word('buyer', 'Buyer'), RATE,
        ...GST_TAX, money('value', 'Invoice value', false)],
      rows: r.b2b.map((x) => ({
        invoice: x.invoiceNumber, date: portalDate(x.date), gstin: x.gstin, buyer: x.name, rate: x.rateBps / 100,
        ...taxCells(x), value: x.invoicePaise,
      })),
    },
    {
      id: 'gst-series', group, title: 'Invoice series',
      hint: 'GSTR-1 table 13 (documents issued). Each terminal has its own series.',
      columns: [word('series', 'Series'), word('from', 'From'), word('to', 'To'), count('total', 'Total'), count('cancelled', 'Cancelled'), count('net', 'Net issued')],
      rows: r.series.map((x) => ({ series: x.series, from: x.from, to: x.to, total: x.issued, cancelled: x.cancelled, net: x.issued - x.cancelled })),
    },
  ];
}
