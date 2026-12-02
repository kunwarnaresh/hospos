import { buildReports, CLOSED, datesIn, liveTables, orderTotals, type Report } from '@hospos/domain';
import { businessDate, formatMoney } from '@hospos/shared';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { usePos } from '@/store/posStore';
import { presetRange } from './ReportsSection';
import { Section } from './ui';

const sum = (report: Report | undefined, key: string) =>
  (report?.rows ?? []).reduce((a, r) => a + Number(r[key] ?? 0), 0);

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-3">
      <p className="text-xs font-semibold uppercase text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}

/** One series of horizontal bars. Each bar carries its own label and value, so colour is never needed to read it. */
function BarList({ title, rows, format }: { title: string; rows: Array<{ label: string; value: number }>; format: (n: number) => string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <figure className="rounded-xl border border-line bg-surface p-3">
      <figcaption className="mb-2 text-sm font-bold">{title}</figcaption>
      {max === 0 ? <p className="py-4 text-center text-sm text-muted">No sales yet.</p> : (
        <ul className="space-y-1.5">
          {rows.map((r) => (
            <li key={r.label} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 text-sm" title={`${r.label}: ${format(r.value)}`}>
              <span className="truncate text-muted">{r.label}</span>
              <span className="h-3 rounded-r bg-surface-2">
                <span className="block h-full rounded-r bg-brand" style={{ width: `${(r.value / max) * 100}%` }} />
              </span>
              <span className="text-right tabular-nums">{format(r.value)}</span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

/** Admin section: today at a glance, the live floor and the last week's trend. */
export function DashboardSection() {
  const data = usePos((s) => s.data);
  const { timezone, currency } = data.outlet;
  const money = (p: number) => formatMoney(p, currency);

  const view = useMemo(() => {
    const now = new Date();
    const pick = (reports: Report[]) => Object.fromEntries(reports.map((r) => [r.id, r]));
    const weekRange = presetRange('week', now, timezone);
    const today = pick(buildReports(data, presetRange('today', now, timezone)));
    const yesterday = pick(buildReports(data, presetRange('yesterday', now, timezone)));
    const week = pick(buildReports(data, weekRange));
    const todayDate = businessDate(now.toISOString(), timezone);
    const running = Object.values(data.orders).filter((o) => !CLOSED.has(o.status));
    const tables = liveTables(data).filter((t) => !t.mergedParentTableId);
    const byDay = new Map(datesIn(weekRange).map((day) => [day, 0]));
    for (const r of week.daily!.rows) byDay.set(String(r.date), Number(r.total));
    return {
      today, yesterday, week, byDay,
      runningValue: running.reduce((a, o) => a + orderTotals(data, o.id).grandTotalPaise, 0),
      runningCount: running.length,
      busyTables: tables.filter((t) => t.activeOrderId).length,
      tableCount: tables.length,
      bookingsToday: Object.values(data.reservations).filter((r) =>
        (r.status === 'PENDING' || r.status === 'CONFIRMED') && businessDate(r.reservationTime, timezone) === todayDate).length,
      lowStock: week.stock!.rows.filter((r) => r.status !== 'OK').length,
    };
  }, [data, timezone]);

  const salesToday = sum(view.today.daily, 'total');
  const salesYesterday = sum(view.yesterday.daily, 'total');
  const billsToday = sum(view.today.daily, 'bills');
  const coversToday = sum(view.today.daily, 'covers');
  const change = salesYesterday > 0 ? Math.round(((salesToday - salesYesterday) / salesYesterday) * 100) : null;
  const weekday = (day: string) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6))).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });

  return (
    <Section title="Dashboard" hint="Settled bills only. Open bills appear once they are paid."
      action={<Link to="/admin/reports" className="inline-flex min-h-11 items-center text-sm font-semibold underline">All reports</Link>}>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile label="Sales today" value={money(salesToday)}
          note={change === null ? `Yesterday ${money(salesYesterday)}` : `${change >= 0 ? '+' : ''}${change}% on yesterday (${money(salesYesterday)})`} />
        <Tile label="Bills today" value={String(billsToday)} note={`Average ${money(billsToday ? Math.round(salesToday / billsToday) : 0)}`} />
        <Tile label="Covers today" value={String(coversToday)} note={`Per cover ${money(coversToday ? Math.round(sum(view.today.zones, 'total') / coversToday) : 0)}`} />
        <Tile label="Running orders" value={String(view.runningCount)} note={`${money(view.runningValue)} not yet paid`} />
        <Tile label="Tables in use" value={`${view.busyTables} / ${view.tableCount}`} />
        <Tile label="Bookings still to come" value={String(view.bookingsToday)} note="Today" />
        <Tile label="Cancelled today" value={String(view.today.cancelled!.rows.length)} note={`${view.today.voids!.rows.length} items voided`} />
        <Tile label="Stock to reorder" value={String(view.lowStock)} note="Ingredients at or below reorder level" />
      </div>
      <div className="grid gap-2 lg:grid-cols-2">
        <BarList title="Sales, last 7 days" format={money}
          rows={[...view.byDay].map(([day, value]) => ({ label: weekday(day), value }))} />
        <BarList title="Sales by hour, today" format={money}
          rows={view.today.hourly!.rows.map((r) => ({ label: String(r.hour).slice(0, 5), value: Number(r.total) }))} />
        <BarList title="Top items, last 7 days" format={(n) => `${n} sold`}
          rows={view.week.items!.rows.slice().sort((a, b) => Number(b.qty) - Number(a.qty)).slice(0, 6).map((r) => ({ label: String(r.item), value: Number(r.qty) }))} />
        <BarList title="Payment methods, today" format={money}
          rows={view.today.payments!.rows.map((r) => ({ label: String(r.method), value: Number(r.amount) }))} />
        <BarList title="Order types, last 7 days" format={money}
          rows={view.week.channels!.rows.map((r) => ({ label: String(r.source), value: Number(r.total) }))} />
        <BarList title="Categories, last 7 days" format={money}
          rows={view.week.categories!.rows.slice(0, 6).map((r) => ({ label: String(r.category), value: Number(r.net) }))} />
      </div>
    </Section>
  );
}
