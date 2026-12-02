import type { TableStatus } from '@hospos/shared';

/**
 * Free tables stay quiet so the eye lands on tables that need staff.
 * `dot` is the status colour on its own, for counts and legends.
 */
export const STATUS_STYLE: Record<TableStatus, { label: string; border: string; badge: string; dot: string }> = {
  AVAILABLE: { label: 'Available', border: 'border-line bg-surface', badge: 'text-ok', dot: 'bg-ok' },
  OCCUPIED: { label: 'Occupied', border: 'border-busy bg-busy/10', badge: 'bg-busy/15 text-busy', dot: 'bg-busy' },
  KOT_RUNNING: { label: 'KOT running', border: 'border-brand bg-brand/10', badge: 'bg-brand/15 text-brand', dot: 'bg-brand' },
  BILL_PRINTED: { label: 'Bill printed', border: 'border-bill bg-bill/10', badge: 'bg-bill/15 text-bill', dot: 'bg-bill' },
  RESERVED: { label: 'Reserved', border: 'border-held bg-held/10', badge: 'bg-held/15 text-held', dot: 'bg-held' },
  DIRTY_CLEANING: { label: 'Cleaning', border: 'border-dirty border-dashed bg-surface', badge: 'bg-dirty/15 text-dirty', dot: 'bg-dirty' },
};
