import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useUi } from '@/store/uiStore';
import { BillTicket } from './print/BillTicket';
import { KotTicket } from './print/KotTicket';
import { ReportSheet } from './print/ReportSheet';

/** Renders the next queued document into the print-only root and opens the print dialog. */
export function PrintHost() {
  const job = useUi((s) => s.printQueue[0]);
  const printed = useUi((s) => s.printed);
  const paperWidth = useUi((s) => s.paperWidth);
  const root = document.getElementById('print-root');

  useEffect(() => {
    if (!job) return;
    // Wait one task so the portal content is laid out before printing.
    const timer = setTimeout(() => {
      window.print();
      printed();
    }, 50);
    return () => clearTimeout(timer);
  }, [job, printed]);

  if (!root || !job) return null;
  let content;
  if (job.kind === 'bill') content = <BillTicket orderId={job.orderId} duplicate={job.duplicate} />;
  else if (job.kind === 'kot') content = job.kotIds.map((id) => <KotTicket key={id} kotId={id} />);
  else content = <ReportSheet report={job.report} range={job.range} />;
  return createPortal(<div className={job.kind === 'report' ? undefined : `paper-${paperWidth}`}>{content}</div>, root);
}
