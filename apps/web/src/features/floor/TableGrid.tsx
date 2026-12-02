import type { Id } from '@hospos/shared';
import { cn } from '@/lib/utils';
import type { TableViewModel } from '@hospos/domain';
import { TableFace } from './TableFace';
import { STATUS_STYLE } from './tableStyles';

interface Props {
  tables: TableViewModel[];
  currency: string;
  selectedIds: ReadonlySet<Id>;
  onTap: (tableId: Id) => void;
}

export function TableGrid({ tables, currency, selectedIds, onTap }: Props) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
      {tables.map((vm) => (
        <li key={vm.table.id}>
          <div
            role="button"
            tabIndex={0}
            aria-label={`Table ${vm.label}, ${STATUS_STYLE[vm.status].label}, ${vm.capacity} seats`}
            data-testid={`table-${vm.table.tableNumber}`}
            data-status={vm.status}
            onClick={() => onTap(vm.table.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onTap(vm.table.id);
              }
            }}
            className={cn('grid h-32 place-items-center rounded-xl border-[3px] p-1', STATUS_STYLE[vm.status].border,
              vm.parentLabel && 'opacity-60', selectedIds.has(vm.table.id) && 'ring-4 ring-fg')}
          >
            <TableFace vm={vm} currency={currency} />
          </div>
        </li>
      ))}
    </ul>
  );
}
