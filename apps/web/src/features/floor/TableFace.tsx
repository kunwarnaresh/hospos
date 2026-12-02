import { formatMoney } from '@hospos/shared';
import { Link2 } from 'lucide-react';
import { useNow } from '@/lib/hooks';
import { cn, formatElapsed, formatTime } from '@/lib/utils';
import { act } from '@/store/posStore';
import type { TableViewModel } from '@hospos/domain';
import { STATUS_STYLE } from './tableStyles';

function Elapsed({ since }: { since: string }) {
  return <span className="font-mono text-xs tabular-nums">{formatElapsed(since, useNow('second'))}</span>;
}

/** The information shown on a table, shared by the canvas and the grid. */
export function TableFace({ vm, currency }: { vm: TableViewModel; currency: string }) {
  const style = STATUS_STYLE[vm.status];
  const busy = vm.status === 'OCCUPIED' || vm.status === 'KOT_RUNNING' || vm.status === 'BILL_PRINTED';
  return (
    <div className="flex flex-col items-center justify-center gap-0.5 text-center leading-tight">
      <span className="text-base font-extrabold">{vm.label}</span>
      {vm.parentLabel ? (
        <span className="flex items-center gap-1 text-xs text-muted"><Link2 className="size-3" />{vm.parentLabel}</span>
      ) : (
        <>
          <span className={cn('rounded-full px-1.5 text-[10px] font-bold uppercase tracking-wide', style.badge)}>{style.label}</span>
          {vm.status === 'AVAILABLE' && <span className="text-xs text-muted">{vm.capacity} Pax</span>}
          {busy && (
            <>
              {vm.seatedAt && <Elapsed since={vm.seatedAt} />}
              <span className="text-sm font-bold">
                {formatMoney(vm.totalPaise ?? 0, currency)}
                {vm.captain && <span className="ml-1 text-[10px] text-muted">{vm.captain}</span>}
              </span>
            </>
          )}
          {vm.status === 'RESERVED' && vm.reservation && (
            <span className="max-w-full truncate text-xs">
              {vm.reservation.guestName.split(' ')[0]} · {formatTime(vm.reservation.reservationTime)}
            </span>
          )}
          {vm.status === 'DIRTY_CLEANING' && (
            <button
              type="button"
              className="min-h-8 rounded-md border border-ok bg-bg/85 px-2 text-xs font-bold text-ok pointer-coarse:min-h-11"
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                act('markClean', { tableId: vm.table.id });
              }}
            >
              Mark Clean
            </button>
          )}
        </>
      )}
    </div>
  );
}
