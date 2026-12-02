// Read-only management reports computed from the POS data. Money stays in paise; the screen formats it.
// GST return figures live in reports.ts; these are the day-to-day restaurant reports.
import {
  businessDate, recipeConsumption, ROLE_LABELS,
  type BillTotals, type Id, type Order, type OrderLine, type Paise,
} from '@hospos/shared';
import type { PosData } from './domain';
import { gstReports } from './reports';
import { activeLines, linesOf, orderTotals, paymentsOf, tableLabel } from './selectors';

export type ColumnKind = 'text' | 'number' | 'money' | 'percent';
export interface ReportColumn {
  key: string;
  header: string;
  kind: ColumnKind;
  /** Added up in the total row. Averages and shares are not. */
  sum?: boolean;
}
export type ReportRow = Record<string, string | number>;
export interface Report {
  id: string;
  group: string;
  title: string;
  hint: string;
  columns: ReportColumn[];
  rows: ReportRow[];
}
/** Business dates (YYYYMMDD in the outlet's timezone), both ends included. */
export interface DateRange { from: string; to: string }

const text = (key: string, header: string): ReportColumn => ({ key, header, kind: 'text' });
const num = (key: string, header: string, sum = true): ReportColumn => ({ key, header, kind: 'number', sum });
const money = (key: string, header: string, sum = true): ReportColumn => ({ key, header, kind: 'money', sum });
const pct = (key: string, header: string): ReportColumn => ({ key, header, kind: 'percent' });

const avg = (total: number, count: number) => (count > 0 ? Math.round(total / count) : 0);
/** Percentage with one decimal. */
const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
const label = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replaceAll('_', ' ');

/** The business date `days` before `now`. */
export function businessDaysAgo(now: Date, timezone: string, days: number): string {
  // shortcut: whole 24h steps, so a DST change can shift the boundary by an hour; fine for IST, revisit for DST outlets.
  return businessDate(new Date(now.getTime() - days * 86_400_000).toISOString(), timezone);
}

/** Every business date in the range, oldest first. */
export function datesIn(range: DateRange): string[] {
  const parse = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
  const out: string[] = [];
  for (let t = parse(range.from); t <= parse(range.to) && out.length < 3660; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10).replaceAll('-', ''));
  }
  return out;
}

interface Sale {
  order: Order;
  totals: BillTotals;
  lines: OrderLine[];
  day: string;
  hour: number;
  tax: Paise;
}

/** Groups items by key and lets `add` total up numbers for each group. */
function tally<T>(items: Iterable<T>, keyOf: (item: T) => string, add: (acc: Record<string, number>, item: T) => void) {
  const groups = new Map<string, Record<string, number>>();
  for (const item of items) {
    const key = keyOf(item);
    const acc = groups.get(key) ?? {};
    add(acc, item);
    groups.set(key, acc);
  }
  return groups;
}
const inc = (acc: Record<string, number>, key: string, by: number) => { acc[key] = (acc[key] ?? 0) + by; };

export function buildReports(d: PosData, range: DateRange): Report[] {
  const tz = d.outlet.timezone;
  const inRange = (at: string | null | undefined): at is string => {
    if (!at) return false;
    const day = businessDate(at, tz);
    return day >= range.from && day <= range.to;
  };
  const hourOf = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' });
  const when = (at: string) => new Date(at).toLocaleString('en-IN', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' });
  const ref = (o: Order) => o.invoiceNumber ?? o.orderNumber ?? o.offlineRef;
  const place = (o: Order) => (o.tableId ? tableLabel(d, o.tableId) : label(o.orderSource));
  const staffName = (id: Id | null) => (id ? d.staff[id]?.fullName ?? 'Removed staff' : 'Not assigned');

  const sales: Sale[] = Object.values(d.orders)
    .filter((o) => o.status === 'PAID' && inRange(o.paidAt))
    .sort((a, b) => a.paidAt!.localeCompare(b.paidAt!))
    .map((order) => {
      const totals = orderTotals(d, order.id);
      return {
        order, totals, lines: activeLines(d, order.id),
        day: businessDate(order.paidAt!, tz),
        hour: Number(hourOf.format(new Date(order.paidAt!))),
        tax: totals.cgstPaise + totals.sgstPaise + totals.igstPaise + totals.vatPaise,
      };
    });
  const grand = sales.reduce((a, s) => a + s.totals.grandTotalPaise, 0);
  const netOfLine = new Map(sales.flatMap((s) => s.totals.lines.map((l) => [l.id, l.netPaise] as const)));
  const soldLines = sales.flatMap((s) => s.lines);
  const payments = Object.values(d.payments).filter((p) => !p.reversedAt && inRange(p.paidAt));

  const bills = (acc: Record<string, number>, s: Sale) => {
    inc(acc, 'bills', 1);
    inc(acc, 'covers', s.order.orderSource === 'DINE_IN' ? s.order.paxCount : 0);
    inc(acc, 'total', s.totals.grandTotalPaise);
  };
  const recipeCost = (l: OrderLine) => {
    let cost = 0;
    for (const [id, qty] of recipeConsumption(d.recipe, l.menuItemId, l.selectedModifiers.map((m) => m.optionId), l.quantity)) {
      cost += qty * (d.inventory[id]?.avgCostPerUnitPaise ?? 0);
    }
    return cost;
  };
  const itemName = (id: Id) => d.items[id]?.name ?? soldLines.find((l) => l.menuItemId === id)!.itemNameSnapshot;

  const reports: Report[] = [];
  const add = (r: Report) => reports.push(r);

  // ---- Sales ----
  add({
    id: 'daily', group: 'Sales', title: 'Daily sales summary', hint: 'Settled bills by the day they were paid.',
    columns: [text('day', 'Date'), num('bills', 'Bills'), num('covers', 'Covers'), money('gross', 'Gross'),
      money('discount', 'Discounts'), money('service', 'Service charge'), money('packaging', 'Packaging'),
      money('tax', 'Tax'), money('roundOff', 'Round off'), money('total', 'Total'), money('avg', 'Average bill', false)],
    rows: [...tally(sales, (s) => s.day, (acc, s) => {
      bills(acc, s);
      inc(acc, 'gross', s.totals.subtotalPaise);
      inc(acc, 'discount', s.totals.discountPaise);
      inc(acc, 'service', s.totals.serviceChargePaise);
      inc(acc, 'packaging', s.totals.packagingPaise);
      inc(acc, 'tax', s.tax);
      inc(acc, 'roundOff', s.totals.roundOffPaise);
    })].map(([day, a]) => ({ day: `${day.slice(6)}/${day.slice(4, 6)}/${day.slice(0, 4)}`, date: day, ...a, avg: avg(a.total!, a.bills!) })),
  });

  add({
    id: 'hourly', group: 'Sales', title: 'Sales by hour', hint: 'When bills were settled. Shows the busy hours.',
    columns: [text('hour', 'Hour'), num('bills', 'Bills'), num('covers', 'Covers'), money('total', 'Total'), money('avg', 'Average bill', false)],
    rows: [...tally(sales, (s) => String(s.hour).padStart(2, '0'), bills)].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([h, a]) => ({ hour: `${h}:00 - ${h}:59`, ...a, avg: avg(a.total!, a.bills!) })),
  });

  add({
    id: 'channels', group: 'Sales', title: 'Sales by order type', hint: 'Dine-in, takeaway, delivery and aggregators.',
    columns: [text('source', 'Order type'), num('bills', 'Bills'), money('total', 'Total'), money('avg', 'Average bill', false), pct('share', 'Share')],
    rows: [...tally(sales, (s) => s.order.orderSource, bills)]
      .map(([source, a]) => ({ source: label(source), ...a, avg: avg(a.total!, a.bills!), share: share(a.total!, grand) })),
  });

  const paid = payments.reduce((a, p) => a + p.amountPaise, 0);
  add({
    id: 'payments', group: 'Sales', title: 'Payment methods', hint: 'Money taken, by when it was received. Reversed payments are left out.',
    columns: [text('method', 'Method'), num('count', 'Payments'), money('amount', 'Amount'), money('tips', 'Tips'), pct('share', 'Share')],
    rows: [...tally(payments, (p) => p.paymentMethod, (acc, p) => {
      inc(acc, 'count', 1);
      inc(acc, 'amount', p.amountPaise);
      inc(acc, 'tips', p.tipAmountPaise);
    })].map(([method, a]) => ({ method: label(method), ...a, share: share(a.amount!, paid) })),
  });

  const itemNet = soldLines.reduce((a, l) => a + (netOfLine.get(l.id) ?? 0), 0);
  const lineSales = (acc: Record<string, number>, l: OrderLine) => {
    inc(acc, 'qty', l.quantity);
    inc(acc, 'net', netOfLine.get(l.id) ?? 0);
  };
  add({
    id: 'items', group: 'Sales', title: 'Item sales', hint: 'Quantity and sales after discounts, before added tax. Best sellers first.',
    columns: [text('code', 'Code'), text('item', 'Item'), text('category', 'Category'), num('qty', 'Quantity'), money('net', 'Sales'), pct('share', 'Share')],
    rows: [...tally(soldLines, (l) => l.menuItemId, lineSales)].map(([id, a]) => {
      const item = d.items[id];
      return {
        code: item?.itemCode ?? '', item: itemName(id), category: (item && d.categories[item.categoryId]?.name) ?? '',
        qty: a.qty!, net: a.net!, share: share(a.net!, itemNet),
      };
    }).sort((a, b) => b.net - a.net),
  });

  add({
    id: 'categories', group: 'Sales', title: 'Category sales', hint: 'Menu categories by sales.',
    columns: [text('category', 'Category'), num('qty', 'Quantity'), money('net', 'Sales'), pct('share', 'Share')],
    rows: [...tally(soldLines, (l) => d.items[l.menuItemId]?.categoryId ?? '', lineSales)]
      .map(([id, a]) => ({ category: d.categories[id]?.name ?? 'Unknown', qty: a.qty!, net: a.net!, share: share(a.net!, itemNet) }))
      .sort((a, b) => b.net - a.net),
  });

  add({
    id: 'modifiers', group: 'Sales', title: 'Add-ons and variants', hint: 'How often each option was chosen and what it added to the price.',
    columns: [text('group', 'Group'), text('option', 'Option'), num('qty', 'Quantity'), money('extra', 'Extra charged')],
    rows: [...tally(soldLines.flatMap((l) => l.selectedModifiers.map((m) => ({ m, qty: l.quantity }))),
      ({ m }) => `${m.groupName}\u0000${m.optionName}`, (acc, { m, qty }) => {
        inc(acc, 'qty', qty);
        inc(acc, 'extra', m.priceDeltaPaise * qty);
      })].map(([key, a]) => {
      const [group, option] = key.split('\u0000');
      return { group: group!, option: option!, qty: a.qty!, extra: a.extra! };
    }).sort((a, b) => b.qty - a.qty),
  });

  const dineIn = sales.filter((s) => s.order.tableId);
  add({
    id: 'zones', group: 'Sales', title: 'Sales by area', hint: 'Dine-in bills by floor zone.',
    columns: [text('zone', 'Area'), num('bills', 'Bills'), num('covers', 'Covers'), money('total', 'Total'), money('perCover', 'Per cover', false)],
    rows: [...tally(dineIn, (s) => d.tables[s.order.tableId!]?.zoneId ?? '', bills)]
      .map(([id, a]) => ({ zone: d.zones[id]?.zoneName ?? 'Unknown', ...a, perCover: avg(a.total!, a.covers!) })),
  });

  add({
    id: 'tables', group: 'Sales', title: 'Table performance', hint: 'Bills, covers and how long guests stayed, from order to payment.',
    columns: [text('table', 'Table'), num('bills', 'Bills'), num('covers', 'Covers'), money('total', 'Total'),
      money('perCover', 'Per cover', false), num('minutes', 'Average minutes', false)],
    rows: [...tally(dineIn, (s) => s.order.tableId!, (acc, s) => {
      bills(acc, s);
      inc(acc, 'stay', (Date.parse(s.order.paidAt!) - Date.parse(s.order.createdAt)) / 60_000);
    })].map(([id, a]) => ({
      table: d.tables[id]?.tableNumber ?? '?', bills: a.bills!, covers: a.covers!, total: a.total!,
      perCover: avg(a.total!, a.covers!), minutes: avg(a.stay!, a.bills!),
    })).sort((a, b) => a.table.localeCompare(b.table, undefined, { numeric: true })),
  });

  const tipsByOrder = tally(payments, (p) => p.orderId, (acc, p) => inc(acc, 'tips', p.tipAmountPaise));
  add({
    id: 'staff', group: 'Sales', title: 'Staff performance', hint: 'Bills by the waiter or captain on the order.',
    columns: [text('staff', 'Staff'), text('role', 'Role'), num('bills', 'Bills'), num('covers', 'Covers'),
      money('total', 'Total'), money('avg', 'Average bill', false), money('tips', 'Tips')],
    rows: [...tally(sales, (s) => s.order.waiterId ?? '', (acc, s) => {
      bills(acc, s);
      inc(acc, 'tips', tipsByOrder.get(s.order.id)?.tips ?? 0);
    })].map(([id, a]) => ({
      staff: staffName(id || null), role: d.staff[id] ? ROLE_LABELS[d.staff[id].role] : '',
      bills: a.bills!, covers: a.covers!, total: a.total!, avg: avg(a.total!, a.bills!), tips: a.tips!,
    })).sort((a, b) => b.total - a.total),
  });

  add({
    id: 'invoices', group: 'Sales', title: 'Bill register', hint: 'Every settled bill with how it was paid.',
    columns: [text('invoice', 'Bill'), text('paidAt', 'Paid'), text('place', 'Table or type'), text('customer', 'Customer'),
      text('waiter', 'Staff'), money('discount', 'Discount'), money('tax', 'Tax'), money('total', 'Total'), text('methods', 'Paid by')],
    rows: sales.map((s) => ({
      invoice: ref(s.order), paidAt: when(s.order.paidAt!), place: place(s.order),
      customer: (s.order.customerId && d.customers[s.order.customerId]?.name) || '',
      waiter: s.order.waiterId ? staffName(s.order.waiterId) : '',
      discount: s.totals.discountPaise, tax: s.tax, total: s.totals.grandTotalPaise,
      methods: [...new Set(paymentsOf(d, s.order.id).map((p) => label(p.paymentMethod)))].join(', '),
    })),
  });

  // Tax figures come from reports.ts (gstReports), which counts invoices by bill date as the returns require.

  // ---- Exceptions ----
  add({
    id: 'discounts', group: 'Exceptions', title: 'Discounts given', hint: 'Settled bills with an item, bill or coupon discount.',
    columns: [text('invoice', 'Bill'), text('paidAt', 'Paid'), text('reason', 'Reason'), text('waiter', 'Staff'),
      money('gross', 'Before discount'), money('discount', 'Discount'), pct('rate', 'Discount %')],
    rows: sales.filter((s) => s.totals.discountPaise > 0).map((s) => ({
      invoice: ref(s.order), paidAt: when(s.order.paidAt!), reason: s.order.billDiscount?.reason || 'Item discount',
      waiter: staffName(s.order.waiterId), gross: s.totals.subtotalPaise, discount: s.totals.discountPaise,
      rate: share(s.totals.discountPaise, s.totals.subtotalPaise),
    })),
  });

  add({
    id: 'cancelled', group: 'Exceptions', title: 'Cancelled orders', hint: 'Orders cancelled or voided, by the day they were opened.',
    columns: [text('order', 'Order'), text('createdAt', 'Opened'), text('place', 'Table or type'), text('status', 'Status'),
      text('reason', 'Reason'), text('waiter', 'Staff'), money('value', 'Value')],
    rows: Object.values(d.orders).filter((o) => (o.status === 'CANCELLED' || o.status === 'VOIDED') && inRange(o.createdAt))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((o) => ({
        order: ref(o), createdAt: when(o.createdAt), place: place(o), status: label(o.status),
        reason: o.cancelReason ?? '', waiter: staffName(o.waiterId),
        value: linesOf(d, o.id).reduce((a, l) => a + l.unitPricePaise * l.quantity, 0),
      })),
  });

  add({
    id: 'voids', group: 'Exceptions', title: 'Voided items', hint: 'Items taken back after the kitchen had them.',
    columns: [text('kot', 'Ticket'), text('at', 'Time'), text('station', 'Station'), text('item', 'Item'),
      num('qty', 'Quantity'), text('reason', 'Reason'), text('order', 'Order')],
    rows: Object.values(d.kots).filter((k) => k.kotType === 'CANCELLATION' && inRange(k.printedAt))
      .sort((a, b) => a.printedAt.localeCompare(b.printedAt))
      .flatMap((k) => k.lines.map((l) => ({
        kot: k.kotNumber, at: when(k.printedAt), station: label(k.kdsStation), item: l.name, qty: l.quantity,
        reason: l.notes.find((n) => n.startsWith('VOID: '))?.slice(6) ?? '',
        order: d.orders[k.orderId] ? ref(d.orders[k.orderId]!) : '',
      }))),
  });

  add({
    id: 'reversals', group: 'Exceptions', title: 'Reversed payments', hint: 'Payments marked as entered in error.',
    columns: [text('at', 'Reversed'), text('order', 'Order'), text('method', 'Method'), money('amount', 'Amount'), text('reason', 'Reason')],
    rows: Object.values(d.payments).filter((p) => inRange(p.reversedAt)).map((p) => ({
      at: when(p.reversedAt!), order: d.orders[p.orderId] ? ref(d.orders[p.orderId]!) : '',
      method: label(p.paymentMethod), amount: p.amountPaise, reason: p.reversalReason ?? '',
    })),
  });

  // ---- Kitchen and floor ----
  add({
    id: 'kitchen', group: 'Kitchen and floor', title: 'Kitchen tickets', hint: 'Tickets sent to each station.',
    columns: [text('station', 'Station'), num('tickets', 'Tickets'), num('addons', 'Add-on tickets'), num('cancels', 'Cancellations'), num('qty', 'Items')],
    rows: [...tally(Object.values(d.kots).filter((k) => inRange(k.printedAt)), (k) => k.kdsStation, (acc, k) => {
      inc(acc, 'tickets', 1);
      inc(acc, 'addons', k.kotType === 'ADDON' ? 1 : 0);
      inc(acc, 'cancels', k.kotType === 'CANCELLATION' ? 1 : 0);
      inc(acc, 'qty', k.kotType === 'CANCELLATION' ? 0 : k.lines.reduce((a, l) => a + l.quantity, 0));
    })].map(([station, a]) => ({ station: label(station), ...a })),
  });

  const bookings = Object.values(d.reservations).filter((r) => inRange(r.reservationTime));
  add({
    id: 'reservations', group: 'Kitchen and floor', title: 'Reservations', hint: 'Bookings and walk-ins by outcome, by the booked time.',
    columns: [text('status', 'Outcome'), num('count', 'Bookings'), num('guests', 'Guests'), pct('share', 'Share')],
    rows: [...tally(bookings, (r) => r.status, (acc, r) => {
      inc(acc, 'count', 1);
      inc(acc, 'guests', r.partySize);
    })].map(([status, a]) => ({ status: label(status), ...a, share: share(a.count!, bookings.length) })),
  });

  // ---- Customers ----
  add({
    id: 'customers', group: 'Customers', title: 'Customer sales', hint: 'Customers attached to settled bills. Highest spend first.',
    columns: [text('name', 'Customer'), text('phone', 'Phone'), num('bills', 'Bills'), money('total', 'Spend'),
      money('avg', 'Average bill', false), num('points', 'Loyalty points', false)],
    rows: [...tally(sales.filter((s) => s.order.customerId), (s) => s.order.customerId!, bills)].map(([id, a]) => {
      const c = d.customers[id];
      return { name: c?.name ?? 'Removed', phone: c?.phone ?? '', bills: a.bills!, total: a.total!, avg: avg(a.total!, a.bills!), points: c?.loyaltyPoints ?? 0 };
    }).sort((a, b) => b.total - a.total),
  });

  // ---- Inventory ----
  const used = new Map<Id, number>();
  for (const l of soldLines) {
    for (const [id, qty] of recipeConsumption(d.recipe, l.menuItemId, l.selectedModifiers.map((m) => m.optionId), l.quantity)) {
      used.set(id, (used.get(id) ?? 0) + qty);
    }
  }
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  add({
    id: 'consumption', group: 'Inventory', title: 'Ingredient usage', hint: 'What the recipes say the sold items used, at average cost.',
    columns: [text('sku', 'SKU'), text('name', 'Ingredient'), text('unit', 'Unit'), num('used', 'Used', false), money('cost', 'Cost')],
    rows: [...used].map(([id, qty]) => {
      const inv = d.inventory[id];
      return { sku: inv?.sku ?? '', name: inv?.name ?? 'Removed', unit: inv?.unitOfMeasure ?? '', used: round3(qty), cost: Math.round(qty * (inv?.avgCostPerUnitPaise ?? 0)) };
    }).sort((a, b) => b.cost - a.cost),
  });

  add({
    id: 'foodcost', group: 'Inventory', title: 'Food cost and margin', hint: 'Recipe cost against sales for each item. Items without a recipe show no cost.',
    columns: [text('item', 'Item'), num('qty', 'Quantity'), money('net', 'Sales'), money('cost', 'Recipe cost'),
      money('margin', 'Margin'), pct('costPct', 'Food cost %')],
    rows: [...tally(soldLines, (l) => l.menuItemId, (acc, l) => {
      lineSales(acc, l);
      inc(acc, 'cost', recipeCost(l));
    })].map(([id, a]) => {
      const cost = Math.round(a.cost!);
      return { item: itemName(id), qty: a.qty!, net: a.net!, cost, margin: a.net! - cost, costPct: share(cost, a.net!) };
    }).sort((a, b) => b.margin - a.margin),
  });

  add({
    id: 'stock', group: 'Inventory', title: 'Stock on hand', hint: 'Stock right now, whatever the dates. Items to reorder first.',
    columns: [text('sku', 'SKU'), text('name', 'Ingredient'), text('unit', 'Unit'), num('stock', 'In stock', false),
      num('reorder', 'Reorder at', false), money('unitCost', 'Average cost', false), money('value', 'Value'), text('status', 'Status')],
    rows: Object.values(d.inventory).map((i) => ({
      sku: i.sku, name: i.name, unit: i.unitOfMeasure, stock: round3(i.currentStock), reorder: i.reorderLevel,
      unitCost: i.avgCostPerUnitPaise, value: Math.round(i.currentStock * i.avgCostPerUnitPaise),
      status: i.currentStock <= 0 ? 'Out' : i.currentStock <= i.reorderLevel ? 'Reorder' : 'OK',
    })).sort((a, b) => (a.status === 'OK' ? 1 : 0) - (b.status === 'OK' ? 1 : 0) || a.name.localeCompare(b.name)),
  });

  return [...reports, ...gstReports(d, range)];
}

/** The total row: summed columns only, with the first column labelled. */
export function reportTotals(report: Report): ReportRow | null {
  if (report.rows.length === 0 || !report.columns.some((c) => c.sum)) return null;
  const row: ReportRow = { [report.columns[0]!.key]: 'Total' };
  for (const c of report.columns) {
    if (c.sum) row[c.key] = report.rows.reduce((a, r) => a + Number(r[c.key] ?? 0), 0);
  }
  return row;
}

/** Spreadsheet text. Money is in rupees with two decimals. */
export function reportCsv(report: Report): string {
  const cell = (value: string | number | undefined, kind: ColumnKind) => {
    const s = value === undefined ? '' : kind === 'money' ? (Number(value) / 100).toFixed(2) : String(value);
    // The apostrophe stops a spreadsheet running a name like "=1+1" as a formula.
    const safe = kind === 'text' && /^[=+\-@]/.test(s) ? `'${s}` : s;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const totals = reportTotals(report);
  return [
    report.columns.map((c) => cell(c.header, 'text')).join(','),
    ...[...report.rows, ...(totals ? [totals] : [])].map((r) => report.columns.map((c) => cell(r[c.key], c.kind)).join(',')),
  ].join('\r\n');
}
