import { TABLE_STATUSES, type Id } from '@hospos/shared';
import { CalendarClock, Pencil, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { AppHeader } from '@/components/AppHeader';
import { SOURCE_LABELS } from '@/components/print/parts';
import { SettlementDialog } from '@/components/SettlementDialog';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { useNow } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { can, CLOSED } from '@hospos/domain';
import { act, usePos } from '@/store/posStore';
import { tableLabel, tableViewModels } from '@hospos/domain';
import { useUi } from '@/store/uiStore';
import { FloorPlanCanvas } from './FloorPlanCanvas';
import { ReservationDock } from './ReservationDock';
import { TableActionsDrawer } from './TableActionsDrawer';
import { TableGrid } from './TableGrid';
import { STATUS_STYLE } from './tableStyles';

type Pick =
  | { kind: 'merge' | 'transfer'; sourceId: Id; chosen: Id[] }
  /** Choosing a table for an order started at the counter. */
  | { kind: 'seat'; orderId: Id };

export function FloorPlanPage() {
  const data = usePos((s) => s.data);
  const online = Object.values(data.orders)
    .filter((o) => o.channelOrderRef && !o.tableId && !CLOSED.has(o.status))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const now = useNow();
  const [zoneId, setZoneId] = useState<Id | 'ALL'>('ALL');
  // The scaled floor plan is unreadable on a phone, so it starts as a grid there.
  const [view, setView] = useState<'canvas' | 'grid'>(() => (window.innerWidth < 640 ? 'grid' : 'canvas'));
  const [editMode, setEditMode] = useState(false);
  const [dockOpen, setDockOpen] = useState(() => window.innerWidth >= 1200);
  const [openId, setOpenId] = useState<Id | null>(null);
  const [selectedId, setSelectedId] = useState<Id | null>(null);
  const navigate = useNavigate();
  const seatOrderId = (useLocation().state as { seatOrderId?: Id } | null)?.seatOrderId;
  const [pick, setPick] = useState<Pick | null>(() => {
    // The saved navigation state can outlive the order, for example after a reload.
    const order = seatOrderId ? usePos.getState().data.orders[seatOrderId] : undefined;
    return order && !order.tableId && order.status === 'OPEN' ? { kind: 'seat', orderId: order.id } : null;
  });
  const [dragMerge, setDragMerge] = useState<{ sourceId: Id; targetId: Id } | null>(null);
  const [settleId, setSettleId] = useState<Id | null>(null);

  const viewModels = tableViewModels(data, now);
  const zones = Object.values(data.zones).sort((a, b) => a.sortOrder - b.sortOrder);
  const visibleZones = zones.filter((z) => zoneId === 'ALL' || z.id === zoneId);
  const inView = viewModels.filter((vm) => zoneId === 'ALL' || vm.table.zoneId === zoneId);
  const opened = viewModels.find((vm) => vm.table.id === openId);
  const editing = editMode && view === 'canvas' && can(data, 'floor.layout');
  const selected = editing && selectedId ? data.tables[selectedId] : undefined;
  const highlighted = new Set<Id>(
    pick ? (pick.kind === 'seat' ? [] : [pick.sourceId, ...pick.chosen]) : selected ? [selected.id] : [],
  );
  const toast = useUi((s) => s.toast);

  const tap = (tableId: Id) => {
    if (editing) {
      setSelectedId(tableId);
      return;
    }
    const table = data.tables[tableId];
    if (!table || table.isArchived) return;
    if (pick?.kind === 'seat') {
      const target = table.mergedParentTableId ?? tableId;
      if (act('assignTable', { orderId: pick.orderId, tableId: target }).ok) {
        navigate(`/pos/terminal/${target}`, { replace: false });
      }
      return;
    }
    if (pick) {
      if (tableId === pick.sourceId) return;
      if (pick.kind === 'transfer') {
        if (act('transferOrder', { fromId: pick.sourceId, toId: tableId }).ok) {
          toast('success', `Order moved to ${table.tableNumber}.`);
          setPick(null);
        }
      } else {
        const chosen = pick.chosen.includes(tableId)
          ? pick.chosen.filter((id) => id !== tableId)
          : [...pick.chosen, tableId];
        setPick({ ...pick, chosen });
      }
      return;
    }
    setOpenId(table.mergedParentTableId ?? tableId);
  };

  const confirmMerge = () => {
    if (pick?.kind !== 'merge') return;
    const merged = pick.chosen.filter((sourceId) => act('mergeTables', { sourceId, targetId: pick.sourceId }).ok);
    if (merged.length) toast('success', `Now serving as ${tableLabel(usePos.getState().data, pick.sourceId)}.`);
    setPick(null);
  };

  return (
    <div className="flex h-full flex-col">
      <AppHeader>
        <ul className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:whitespace-nowrap" aria-label="Table counts">
          {TABLE_STATUSES.map((status) => {
            const count = viewModels.filter((vm) => vm.status === status && !vm.parentLabel).length;
            return (
              <li key={status} data-testid={`stat-${status}`}
                className={cn('flex shrink-0 items-center gap-1.5 text-xs', count ? 'font-semibold text-fg' : 'text-muted')}>
                <span aria-hidden className={cn('size-2 rounded-full', STATUS_STYLE[status].dot, !count && 'opacity-40')} />
                {STATUS_STYLE[status].label}: {count}
              </li>
            );
          })}
        </ul>
      </AppHeader>

      {/* On a phone the toolbar scrolls sideways instead of stacking above the tables. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[&_*]:shrink-0 max-sm:[&_button]:whitespace-nowrap">
        <div className="flex flex-wrap gap-1 max-sm:flex-nowrap" role="group" aria-label="Floor zones">
          <Button size="sm" active={zoneId === 'ALL'} onClick={() => setZoneId('ALL')}>All Zones</Button>
          {zones.map((z) => <Button key={z.id} size="sm" active={zoneId === z.id} onClick={() => setZoneId(z.id)}>{z.zoneName}</Button>)}
        </div>
        <div className="ml-auto flex flex-wrap gap-2 max-sm:flex-nowrap">
          <div className="flex gap-1" role="group" aria-label="View">
            <Button size="sm" active={view === 'canvas'} onClick={() => setView('canvas')}>Floor Canvas</Button>
            <Button size="sm" active={view === 'grid'} onClick={() => { setView('grid'); setEditMode(false); }}>Compact Grid</Button>
          </div>
          {can(data, 'floor.layout') && (
            <Button size="sm" active={editing} disabled={view !== 'canvas'}
              onClick={() => { setEditMode(!editMode); setPick(null); setSelectedId(null); }}>
              <Pencil className="size-4" />{editing ? 'Done editing' : 'Edit layout'}
            </Button>
          )}
          <Button size="sm" active={dockOpen} onClick={() => setDockOpen(!dockOpen)}>
            <CalendarClock className="size-4" />Waitlist
          </Button>
        </div>
      </div>

      {pick && (
        <div role="status" className="flex flex-wrap items-center gap-3 border-b-2 border-held bg-held/15 px-3 py-2 text-sm font-semibold">
          {pick.kind === 'seat'
            ? 'Tap a free table to seat the counter order.'
            : pick.kind === 'transfer'
              ? `Tap a free table to receive the order from ${tableLabel(data, pick.sourceId)}.`
              : `Tap the tables to join with ${tableLabel(data, pick.sourceId)} (${pick.chosen.length} selected).`}
          <div className="ml-auto flex gap-2">
            {pick.kind === 'merge' && <Button size="sm" variant="primary" disabled={pick.chosen.length === 0} onClick={confirmMerge}>Confirm merge</Button>}
            <Button size="sm" onClick={() => {
              setPick(null);
              if (pick.kind === 'seat') navigate('.', { replace: true, state: null });
            }}>Cancel</Button>
          </div>
        </div>
      )}

      {editing && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2 px-3 py-2 text-sm">
          {selected ? (
            <>
              <b>Table {selected.tableNumber}</b>
              <Button size="sm" onClick={() => act('reshapeTable', { tableId: selected.id, rotateBy: 15 })}><RotateCw className="size-4" />Rotate 15°</Button>
              <Button size="sm" onClick={() => act('reshapeTable', { tableId: selected.id, widthPx: selected.widthPx - 10 })}>Narrower</Button>
              <Button size="sm" onClick={() => act('reshapeTable', { tableId: selected.id, widthPx: selected.widthPx + 10 })}>Wider</Button>
              <Button size="sm" onClick={() => act('reshapeTable', { tableId: selected.id, heightPx: selected.heightPx - 10 })}>Shorter</Button>
              <Button size="sm" onClick={() => act('reshapeTable', { tableId: selected.id, heightPx: selected.heightPx + 10 })}>Taller</Button>
              <span className="text-muted">{selected.posX}, {selected.posY} · {selected.rotationDeg}°</span>
            </>
          ) : (
            <span className="text-muted">Drag tables to arrange them. Tap one to rotate or resize.</span>
          )}
        </div>
      )}

      {online.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2 px-3 py-2 text-sm" role="group" aria-label="Online orders">
          <b>Online orders</b>
          {online.map((o) => (
            <Button key={o.id} size="sm" onClick={() => { if (act('openCounterOrder', { orderId: o.id }).ok) navigate('/pos/terminal/counter'); }}>
              {SOURCE_LABELS[o.orderSource]} {o.channelOrderRef}
            </Button>
          ))}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <main className={cn('min-w-0 flex-1 space-y-4 overflow-y-auto p-3', dockOpen && 'max-sm:hidden')}>
          {view === 'grid' ? (
            <TableGrid tables={inView} currency={data.outlet.currency} selectedIds={highlighted} onTap={tap} />
          ) : (
            visibleZones.map((zone) => (
              <FloorPlanCanvas
                key={zone.id}
                zone={zone}
                tables={viewModels.filter((vm) => vm.table.zoneId === zone.id)}
                currency={data.outlet.currency}
                editMode={editing}
                selectedIds={highlighted}
                onTap={tap}
                onMove={(tableId, posX, posY) => { setSelectedId(tableId); act('moveTable', { tableId, posX, posY }); }}
                onMergeRequest={(sourceId, targetId) => setDragMerge({ sourceId, targetId })}
              />
            ))
          )}
        </main>
        {dockOpen && <ReservationDock />}
      </div>

      {opened && !pick && (
        <TableActionsDrawer
          vm={opened}
          onClose={() => setOpenId(null)}
          onStartPick={(kind, sourceId) => { setOpenId(null); setPick({ kind, sourceId, chosen: [] }); }}
          onSettle={(orderId) => { setOpenId(null); setSettleId(orderId); }}
        />
      )}

      {dragMerge && (
        <Modal open onClose={() => setDragMerge(null)} title="Merge tables?"
          description={`${tableLabel(data, dragMerge.sourceId)} joins ${tableLabel(data, dragMerge.targetId)} on one bill.`}>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => setDragMerge(null)}>Keep separate</Button>
            <Button size="lg" variant="primary" onClick={() => {
              if (act('mergeTables', dragMerge).ok) toast('success', `Now serving as ${tableLabel(usePos.getState().data, dragMerge.targetId)}.`);
              setDragMerge(null);
            }}>Merge</Button>
          </div>
        </Modal>
      )}

      {settleId && <SettlementDialog orderId={settleId} onClose={() => setSettleId(null)} />}
    </div>
  );
}
