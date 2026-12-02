import { tableLabel } from '@hospos/domain';
import type { Id, KdsStation, KotType } from '@hospos/shared';
import { usePos } from '@/store/posStore';
import { dateTime, Row, Rule, SOURCE_LABELS } from './parts';

const KOT_TITLES: Record<KotType, string> = {
  NEW: 'NEW ORDER', ADDON: 'ADD-ON', MODIFICATION: 'CHANGED', CANCELLATION: '*** CANCEL ***',
};
const STATIONS: Record<KdsStation, string> = {
  MAIN_KITCHEN: 'Main kitchen', TANDOOR: 'Tandoor', BAR: 'Bar', DESSERT: 'Dessert', COLD_COUNTER: 'Cold counter',
};

/** Kitchen order ticket: large type for the table and items, no prices. */
export function KotTicket({ kotId }: { kotId: Id }) {
  const d = usePos((s) => s.data);
  const kot = d.kots[kotId];
  const order = kot && d.orders[kot.orderId];
  if (!kot || !order) return null;
  const printed = dateTime(kot.printedAt, d.outlet.timezone);
  const waiter = order.waiterId ? d.staff[order.waiterId]?.fullName : undefined;
  const cancel = kot.kotType === 'CANCELLATION';
  const quantity = kot.lines.reduce((a, l) => a + l.quantity, 0);

  return (
    <article className="ticket" data-testid="kot-ticket">
      <div className={cancel ? 'p-banner p-title' : 'p-center p-title'}>KOT {KOT_TITLES[kot.kotType]}</div>
      <Row label={<span className="p-big">{kot.kotNumber}</span>} value={STATIONS[kot.kdsStation]} className="p-strong" />
      <Rule double />
      <div className="p-big p-center">
        {order.tableId ? `Table ${tableLabel(d, order.tableId)}` : SOURCE_LABELS[order.orderSource]}
      </div>
      <Row label={`Order ${order.orderNumber ?? order.offlineRef}`} value={`${printed.date} ${printed.time}`} className="p-small" />
      {(waiter || (order.tableId && order.paxCount > 0)) && (
        <Row label={waiter ? `Server: ${waiter}` : ''} value={order.tableId && order.paxCount > 0 ? `Guests: ${order.paxCount}` : ''} className="p-small" />
      )}
      <Rule />
      <table className="p-kot">
        <thead><tr><th className="p-num">Qty</th><th>Item</th></tr></thead>
        {kot.lines.map((l) => (
          <tbody key={l.lineId}>
            <tr className="p-kot-line"><td className="p-num">{l.quantity}</td><td>{cancel ? <s>{l.name}</s> : l.name}</td></tr>
            {l.modifiers.length > 0 && <tr><td /><td>+ {l.modifiers.join(', ')}</td></tr>}
            {l.notes.length > 0 && <tr><td /><td className="p-strong">&gt;&gt; {l.notes.join(', ')}</td></tr>}
          </tbody>
        ))}
      </table>
      <Rule />
      <Row label={`Items: ${kot.lines.length}`} value={`Qty: ${quantity}`} className="p-small" />
    </article>
  );
}
