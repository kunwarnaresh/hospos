import { reportTotals, type DateRange, type Report } from '@hospos/domain';
import { usePos } from '@/store/posStore';
import { formatCell } from '@/features/admin/ReportsSection';
import { dateTime } from './parts';

const day = (yyyymmdd: string) => `${yyyymmdd.slice(6)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(0, 4)}`;

/** A report on A4 paper, with the outlet's registration details and the period it covers. */
export function ReportSheet({ report, range }: { report: Report; range: DateRange }) {
  const d = usePos((s) => s.data);
  const { outlet } = d;
  const totals = reportTotals(report);
  const now = dateTime(new Date().toISOString(), outlet.timezone);
  const by = d.staff[d.currentStaffId]?.fullName;
  const cell = (row: Record<string, string | number | undefined>, key: string) =>
    formatCell(row[key], report.columns.find((c) => c.key === key)!, outlet.currency);

  return (
    <article className="sheet" data-testid="report-sheet">
      <header className="s-head">
        <div>
          <div className="s-brand">{outlet.outletName}</div>
          <div>{outlet.addressLine1}, {outlet.city}, {outlet.state} - {outlet.pincode}</div>
          <div>
            {outlet.gstin && <>GSTIN: {outlet.gstin}</>}
            {outlet.gstin && outlet.fssaiNumber && ' · '}
            {outlet.fssaiNumber && <>FSSAI Lic. No.: {outlet.fssaiNumber}</>}
          </div>
        </div>
        <div className="s-right">
          <div className="s-group">{report.group}</div>
          <div className="s-title">{report.title}</div>
          <div>Period: {range.from === range.to ? day(range.from) : `${day(range.from)} to ${day(range.to)}`}</div>
        </div>
      </header>
      {outlet.isDemo && <div className="p-banner">DEMO DATA - FOR TESTING ONLY</div>}
      {report.hint && <p className="s-hint">{report.hint}</p>}
      {report.rows.length === 0
        ? <p>Nothing for these dates.</p>
        : (
          <table className="s-table">
            <thead>
              <tr>{report.columns.map((c) => <th key={c.key} className={c.kind === 'text' ? '' : 'p-num'}>{c.header}</th>)}</tr>
            </thead>
            <tbody>
              {report.rows.map((row, i) => (
                <tr key={i}>{report.columns.map((c) => <td key={c.key} className={c.kind === 'text' ? '' : 'p-num'}>{cell(row, c.key)}</td>)}</tr>
              ))}
            </tbody>
            {totals && (
              <tfoot>
                <tr>{report.columns.map((c) => <td key={c.key} className={c.kind === 'text' ? '' : 'p-num'}>{cell(totals, c.key)}</td>)}</tr>
              </tfoot>
            )}
          </table>
        )}
      <footer className="s-foot">
        Amounts in ₹. Printed {now.date} {now.time}{by ? ` by ${by}` : ''}.
      </footer>
    </article>
  );
}
