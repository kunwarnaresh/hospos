import { businessDaysAgo, buildReports, reportCsv, reportTotals, type DateRange, type Report, type ReportColumn, type ReportRow } from '@hospos/domain';
import { businessDate, formatMoney } from '@hospos/shared';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { usePos } from '@/store/posStore';
import { useUi } from '@/store/uiStore';
import { DataTable, Section } from './ui';

const PRESETS = {
  today: 'Today',
  yesterday: 'Yesterday',
  week: 'Last 7 days',
  month: 'This month',
  days30: 'Last 30 days',
  custom: 'Choose dates',
} as const;
type Preset = keyof typeof PRESETS;

export function presetRange(preset: Exclude<Preset, 'custom'>, now: Date, timezone: string): DateRange {
  const today = businessDate(now.toISOString(), timezone);
  const ago = (days: number) => businessDaysAgo(now, timezone, days);
  switch (preset) {
    case 'today': return { from: today, to: today };
    case 'yesterday': return { from: ago(1), to: ago(1) };
    case 'week': return { from: ago(6), to: today };
    case 'month': return { from: `${today.slice(0, 6)}01`, to: today };
    case 'days30': return { from: ago(29), to: today };
  }
}

// <input type="date"> speaks YYYY-MM-DD; the reports use YYYYMMDD.
const toInput = (day: string) => `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
const fromInput = (value: string) => value.replaceAll('-', '');

export function formatCell(value: string | number | undefined, column: ReportColumn, currency: string): string {
  if (value === undefined) return '';
  if (column.kind === 'money') return formatMoney(Number(value), currency);
  if (column.kind === 'percent') return `${value}%`;
  if (column.kind === 'number') return Number(value).toLocaleString('en-IN');
  return String(value);
}

function download(report: Report, range: DateRange) {
  // The byte-order mark makes Excel read the rupee sign and names correctly.
  const url = URL.createObjectURL(new Blob(['﻿', reportCsv(report)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${report.id}-${range.from}-${range.to}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Admin section: every report for a chosen date range, as a table with a CSV download. */
export function ReportsSection() {
  const data = usePos((s) => s.data);
  const tz = data.outlet.timezone;
  const [preset, setPreset] = useState<Preset>('today');
  const [range, setRange] = useState<DateRange>(() => presetRange('today', new Date(), tz));
  const [reportId, setReportId] = useState('daily');
  const reports = useMemo(() => buildReports(data, range), [data, range]);
  const report = reports.find((r) => r.id === reportId) ?? reports[0]!;
  const groups = [...new Set(reports.map((r) => r.group))];
  const totals = reportTotals(report);
  const rows: Array<{ row: ReportRow; i: number }> = [...report.rows, ...(totals ? [totals] : [])].map((row, i) => ({ row, i }));
  const badRange = range.from > range.to;

  const choosePreset = (next: Preset) => {
    setPreset(next);
    if (next !== 'custom') setRange(presetRange(next, new Date(), tz));
  };

  return (
    <Section title="Reports" hint={report.hint}
      action={
        <div className="flex gap-2">
          <Button disabled={report.rows.length === 0 || badRange} onClick={() => useUi.getState().print({ kind: 'report', report, range })}>Print</Button>
          <Button variant="primary" disabled={report.rows.length === 0} onClick={() => download(report, range)}>Download CSV</Button>
        </div>
      }>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-sm text-muted">
          Report
          <Select aria-label="Report" value={report.id} onChange={(e) => setReportId(e.target.value)}>
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {reports.filter((r) => r.group === g).map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}
              </optgroup>
            ))}
          </Select>
        </label>
        <label className="block text-sm text-muted">
          Dates
          <Select aria-label="Dates" value={preset} onChange={(e) => choosePreset(e.target.value as Preset)}>
            {Object.entries(PRESETS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </Select>
        </label>
        <label className="block text-sm text-muted">
          From
          <Input type="date" aria-label="From" value={toInput(range.from)} required
            onChange={(e) => { if (e.target.value) { setPreset('custom'); setRange({ ...range, from: fromInput(e.target.value) }); } }} />
        </label>
        <label className="block text-sm text-muted">
          To
          <Input type="date" aria-label="To" value={toInput(range.to)} required
            onChange={(e) => { if (e.target.value) { setPreset('custom'); setRange({ ...range, to: fromInput(e.target.value) }); } }} />
        </label>
      </div>
      {badRange && <p role="alert" className="text-sm text-dirty">The start date is after the end date.</p>}
      <DataTable<{ row: ReportRow; i: number }> label={report.title} rows={rows} rowKey={({ i }) => String(i)}
        empty="Nothing for these dates."
        columns={report.columns.map((c) => ({
          header: c.header,
          numeric: c.kind !== 'text',
          cell: ({ row }) => {
            const value = formatCell(row[c.key], c, data.outlet.currency);
            return row === totals ? <strong>{value}</strong> : value;
          },
        }))} />
    </Section>
  );
}
