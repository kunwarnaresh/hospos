import { formatMoney, type Id } from '@hospos/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { ReasonDialog } from '@/components/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { formatTime } from '@/lib/utils';
import { printBill, prepareSettlement } from '@/store/orderActions';
import { act, usePos } from '@/store/posStore';
import { activeLines, mergedChildren, paidPaise, type TableViewModel } from '@hospos/domain';
import { useUi } from '@/store/uiStore';
import { STATUS_STYLE } from './tableStyles';

interface Props {
  vm: TableViewModel;
  onClose: () => void;
  onStartPick: (kind: 'merge' | 'transfer', sourceId: Id) => void;
  onSettle: (orderId: Id) => void;
}

export function TableActionsDrawer({ vm, onClose, onStartPick, onSettle }: Props) {
  const data = usePos((s) => s.data);
  const navigate = useNavigate();
  const [cancelling, setCancelling] = useState(false);
  const { table } = vm;
  const order = table.activeOrderId ? data.orders[table.activeOrderId] : undefined;
  const lines = order ? activeLines(data, order.id) : [];
  const children = mergedChildren(data, table.id);
  const billed = order?.status === 'BILLED';
  const nothingSent = lines.every((l) => l.itemStatus === 'PENDING_KOT');
  const free = !order && vm.status !== 'DIRTY_CLEANING';
  const money = (p: number) => formatMoney(p, data.outlet.currency);

  const openTerminal = () => navigate(`/pos/terminal/${table.id}`);

  return (
    <>
      <Modal open side="sheet" onClose={onClose} title={`Table ${vm.label}`}
        description={`${STATUS_STYLE[vm.status].label} · ${vm.capacity} seats`}>
        <div className="space-y-4">
          {vm.reservation && !order && (
            <div className="rounded-lg border border-held p-3 text-sm">
              <p className="font-bold">{vm.reservation.guestName} · party of {vm.reservation.partySize}</p>
              <p className="text-muted">{formatTime(vm.reservation.reservationTime)}{vm.reservation.specialRequests && ` · ${vm.reservation.specialRequests}`}</p>
              <Button variant="success" className="mt-2 w-full"
                onClick={() => {
                  const result = act('seatReservation', { reservationId: vm.reservation!.id, tableId: table.id });
                  if (result.ok) navigate(`/pos/terminal/${result.value.tableId}`);
                }}>Seat this guest</Button>
            </div>
          )}

          {order && (
            <div className="rounded-lg bg-surface-2 p-3 text-sm">
              <div className="flex justify-between"><span className="text-muted">{order.offlineRef} · {order.paxCount} guests</span><b className="text-base">{money(vm.totalPaise ?? 0)}</b></div>
              <ul className="mt-2 space-y-0.5">
                {lines.map((l) => (
                  <li key={l.id} className="flex justify-between gap-2">
                    <span>{l.quantity} × {l.itemNameSnapshot}</span>
                    <span className="text-xs text-muted">{l.itemStatus === 'PENDING_KOT' ? 'not sent' : 'sent'}</span>
                  </li>
                ))}
                {lines.length === 0 && <li className="text-muted">No items yet.</li>}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {vm.status === 'DIRTY_CLEANING' && (
              <Button variant="success" size="lg" className="col-span-2"
                onClick={() => { if (act('markClean', { tableId: table.id }).ok) onClose(); }}>Mark Clean</Button>
            )}
            {(free || order) && (
              <Button variant="primary" size="lg" className="col-span-2" onClick={openTerminal}>
                {order ? 'Open order' : 'New order'}
              </Button>
            )}
            {order && !billed && (
              <Button size="lg" disabled={lines.length === 0}
                onClick={() => { if (printBill(order.id)) onClose(); }}>Print bill</Button>
            )}
            {order && billed && (
              <>
                <Button size="lg" onClick={() => useUi.getState().print({ kind: 'bill', orderId: order.id, duplicate: true })}>Reprint bill</Button>
                <Button size="lg" disabled={paidPaise(data, order.id) > 0}
                  onClick={() => act('reopenBill', { orderId: order.id })}>Reopen bill</Button>
              </>
            )}
            {order && (
              <Button size="lg" disabled={lines.length === 0}
                onClick={() => { if (prepareSettlement(order.id)) onSettle(order.id); }}>Settle / Split</Button>
            )}
            {order && <Button size="lg" onClick={() => onStartPick('transfer', table.id)}>Transfer table</Button>}
            {vm.status !== 'DIRTY_CLEANING' && !billed && (
              <Button size="lg" onClick={() => onStartPick('merge', table.id)}>Merge tables</Button>
            )}
            {children.length > 0 && !billed && (
              <Button size="lg" onClick={() => { if (act('unmergeTables', { parentId: table.id }).ok) onClose(); }}>Unmerge</Button>
            )}
            {order && !billed && nothingSent && (
              <Button size="lg" variant="danger" onClick={() => setCancelling(true)}>Cancel order</Button>
            )}
          </div>
        </div>
      </Modal>
      {cancelling && order && (
        <ReasonDialog
          title={`Cancel order on ${vm.label}`}
          suggestions={['Guest left', 'Opened by mistake']}
          confirmLabel="Cancel order"
          onClose={() => setCancelling(false)}
          onConfirm={(reason) => {
            const done = act('cancelOrder', { orderId: order.id, reason }).ok;
            if (done) onClose();
            return done;
          }}
        />
      )}
    </>
  );
}
