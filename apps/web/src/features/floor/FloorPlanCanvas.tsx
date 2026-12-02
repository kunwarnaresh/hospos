import {
  DndContext, KeyboardSensor, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent,
} from '@dnd-kit/core';
import type { FloorZone, Id } from '@hospos/shared';
import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { FLOOR_HEIGHT as CANVAS_HEIGHT, FLOOR_WIDTH as CANVAS_WIDTH } from '@hospos/domain';
import type { TableViewModel } from '@hospos/domain';
import { TableFace } from './TableFace';
import { STATUS_STYLE } from './tableStyles';

const SNAP = 10;
const MAX_SCALE = 1.4;

export interface FloorPlanCanvasProps {
  zone: FloorZone;
  tables: TableViewModel[];
  currency: string;
  /** Edit mode rearranges the layout; service mode taps and merges. */
  editMode: boolean;
  selectedIds: ReadonlySet<Id>;
  onTap: (tableId: Id) => void;
  onMove: (tableId: Id, posX: number, posY: number) => void;
  /** Service mode: one table was dragged onto another. */
  onMergeRequest: (sourceId: Id, targetId: Id) => void;
}

export function snapToCanvas(value: number, size: number, limit: number): number {
  return Math.min(Math.max(0, Math.round(value / SNAP) * SNAP), Math.max(0, limit - size));
}

// A table can never be dropped on itself.
const otherTableUnderPointer: CollisionDetection = (args) =>
  pointerWithin(args).filter((c) => c.id !== args.active.id);

interface NodeProps {
  vm: TableViewModel;
  scale: number;
  currency: string;
  editMode: boolean;
  selected: boolean;
  onTap: (tableId: Id) => void;
}

function TableNode({ vm, scale, currency, editMode, selected, onTap }: NodeProps) {
  const { table } = vm;
  const mergeable = !vm.parentLabel && vm.status !== 'DIRTY_CLEANING' && vm.status !== 'BILL_PRINTED';
  const drag = useDraggable({ id: table.id, disabled: !editMode && !mergeable });
  const drop = useDroppable({ id: table.id, disabled: editMode || !mergeable });
  const style = STATUS_STYLE[vm.status];
  const dx = (drag.transform?.x ?? 0) / scale;
  const dy = (drag.transform?.y ?? 0) / scale;

  return (
    <div
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      {...drag.attributes}
      {...drag.listeners}
      role="button"
      tabIndex={0}
      aria-disabled={false}
      aria-label={`Table ${vm.label}, ${style.label}, ${vm.capacity} seats`}
      data-testid={`table-${table.tableNumber}`}
      data-status={vm.status}
      onClick={() => onTap(table.id)}
      onKeyDown={(e) => {
        if (!editMode && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onTap(table.id);
        } else {
          drag.listeners?.onKeyDown?.(e);
        }
      }}
      className={cn('absolute grid touch-none select-none place-items-center', drag.isDragging && 'z-20 opacity-80')}
      style={{
        left: table.posX, top: table.posY, width: table.widthPx, height: table.heightPx,
        transform: `translate3d(${dx}px, ${dy}px, 0)`,
      }}
    >
      <div
        aria-hidden
        className={cn(
          'absolute inset-0 border-[3px]',
          table.shape === 'ROUND' ? 'rounded-full' : 'rounded-2xl',
          style.border,
          vm.parentLabel && 'opacity-60',
          editMode && 'cursor-move',
          selected && 'ring-4 ring-fg',
          drop.isOver && !drag.isDragging && 'ring-4 ring-held',
        )}
        style={{ transform: `rotate(${table.rotationDeg}deg)` }}
      />
      <div className="relative max-w-full px-1">
        <TableFace vm={vm} currency={currency} />
      </div>
    </div>
  );
}

export function FloorPlanCanvas({
  zone, tables, currency, editMode, selectedIds, onTap, onMove, onMergeRequest,
}: FloorPlanCanvasProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setScale(Math.min(MAX_SCALE, element.clientWidth / CANVAS_WIDTH) || 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The distance threshold keeps a tap from being read as a drag.
  const pointer = useSensor(PointerSensor, { activationConstraint: { distance: 8 } });
  const keyboard = useSensor(KeyboardSensor);
  const sensors = useSensors(pointer, editMode ? keyboard : null);

  const handleDragEnd = ({ active, over, delta }: DragEndEvent) => {
    const vm = tables.find((t) => t.table.id === active.id);
    if (!vm) return;
    if (editMode) {
      const { posX, posY, widthPx, heightPx } = vm.table;
      const x = snapToCanvas(posX + delta.x / scale, widthPx, CANVAS_WIDTH);
      const y = snapToCanvas(posY + delta.y / scale, heightPx, CANVAS_HEIGHT);
      if (x !== posX || y !== posY) onMove(vm.table.id, x, y);
    } else if (over && over.id !== active.id) {
      onMergeRequest(String(active.id), String(over.id));
    }
  };

  return (
    <section aria-label={`${zone.zoneName} floor plan`}>
      <h2 className="mb-1 text-sm font-bold text-muted">
        {zone.zoneName}
        {zone.priceMultiplier !== 1 && <span className="ml-2 text-xs">prices ×{zone.priceMultiplier.toFixed(2)}</span>}
      </h2>
      <div ref={frame} className="w-full overflow-hidden" style={{ height: CANVAS_HEIGHT * scale }}>
        <DndContext id={zone.id} sensors={sensors} collisionDetection={otherTableUnderPointer} onDragEnd={handleDragEnd}>
          <div
            className={cn('relative origin-top-left rounded-2xl border border-line bg-surface', editMode && 'border-dashed')}
            style={{
              width: CANVAS_WIDTH,
              height: CANVAS_HEIGHT,
              transform: `scale(${scale})`,
              backgroundImage: editMode ? 'radial-gradient(var(--line) 1px, transparent 1px)' : undefined,
              backgroundSize: '20px 20px',
            }}
          >
            {tables.map((vm) => (
              <TableNode
                key={vm.table.id}
                vm={vm}
                scale={scale}
                currency={currency}
                editMode={editMode}
                selected={selectedIds.has(vm.table.id)}
                onTap={onTap}
              />
            ))}
          </div>
        </DndContext>
      </div>
    </section>
  );
}
