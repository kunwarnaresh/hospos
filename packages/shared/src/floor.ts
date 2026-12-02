import type { TableStatus } from './enums';
import type { Id, Reservation, RestaurantTable } from './types';

const MINUTE = 60_000;
export const RESERVATION_HOLD_MINUTES = 45;
/** Reservations running this late are still held for the guest. */
export const RESERVATION_GRACE_MINUTES = 15;
const MIN_REMAINING_MINUTES = 5;
const BILL_PRINTED_REMAINING = 8;
const CLEANING_REMAINING = 5;

export interface TurnSample { partySize: number; minutes: number }

/** Median historical turn time for similar parties, with a size-based fallback. */
export function expectedTurnMinutes(history: readonly TurnSample[], partySize: number): number {
  const similar = history
    .filter((s) => Math.abs(s.partySize - partySize) <= 1)
    .map((s) => s.minutes)
    .sort((a, b) => a - b);
  if (similar.length < 5) return partySize <= 2 ? 50 : partySize <= 4 ? 65 : 85;
  const middle = Math.floor(similar.length / 2);
  return similar.length % 2 ? similar[middle]! : Math.round((similar[middle - 1]! + similar[middle]!) / 2);
}

/** Confirmed or pending booking holding this table within the next 45 minutes. */
export function upcomingReservation(
  tableId: Id, reservations: readonly Reservation[], now: Date,
): Reservation | null {
  const from = now.getTime() - RESERVATION_GRACE_MINUTES * MINUTE;
  const to = now.getTime() + RESERVATION_HOLD_MINUTES * MINUTE;
  return reservations
    .filter((r) => r.assignedTableId === tableId && (r.status === 'CONFIRMED' || r.status === 'PENDING'))
    .filter((r) => {
      const at = new Date(r.reservationTime).getTime();
      return at >= from && at <= to;
    })
    .sort((a, b) => a.reservationTime.localeCompare(b.reservationTime))[0] ?? null;
}

/** Status to display: an available table with an imminent booking shows as reserved. */
export function displayStatus(
  table: RestaurantTable, reservations: readonly Reservation[], now: Date,
): TableStatus {
  if (table.status === 'AVAILABLE' && upcomingReservation(table.id, reservations, now)) return 'RESERVED';
  return table.status;
}

/**
 * Open bookings on a table that overlap a seating starting at `startMs`. Bookings
 * more than the grace period overdue at `now` are treated as no-shows.
 */
function conflicts(
  tableId: Id, reservations: readonly Reservation[], now: Date, startMs: number, durationMinutes: number,
  ignoreReservationId: Id | null,
): Reservation[] {
  const endMs = startMs + durationMinutes * MINUTE;
  return reservations.filter((r) => {
    if (r.id === ignoreReservationId || r.assignedTableId !== tableId) return false;
    if (r.status !== 'CONFIRMED' && r.status !== 'PENDING') return false;
    const from = new Date(r.reservationTime).getTime();
    if (from < now.getTime() - RESERVATION_GRACE_MINUTES * MINUTE) return false;
    return from < endMs && from + r.durationMinutes * MINUTE > startMs;
  });
}

/**
 * Smallest free table that seats the party without colliding with a later booking.
 */
export function bestFitTable(
  tables: readonly RestaurantTable[],
  reservations: readonly Reservation[],
  partySize: number,
  now: Date,
  options: { turnMinutes: number; reservationId?: Id | null },
): RestaurantTable | null {
  return tables
    .filter((t) =>
      t.status === 'AVAILABLE' && !t.mergedParentTableId && t.seatingCapacity >= partySize &&
      conflicts(t.id, reservations, now, now.getTime(), options.turnMinutes, options.reservationId ?? null).length === 0)
    .sort((a, b) =>
      a.seatingCapacity - b.seatingCapacity ||
      a.tableNumber.localeCompare(b.tableNumber, undefined, { numeric: true }))[0] ?? null;
}

function minutesUntilFree(table: RestaurantTable, history: readonly TurnSample[], now: Date): number {
  switch (table.status) {
    case 'AVAILABLE':
    case 'RESERVED':
      return 0;
    case 'DIRTY_CLEANING':
      return CLEANING_REMAINING;
    case 'BILL_PRINTED':
      return BILL_PRINTED_REMAINING;
    case 'OCCUPIED':
    case 'KOT_RUNNING': {
      const elapsed = table.seatedAt ? (now.getTime() - new Date(table.seatedAt).getTime()) / MINUTE : 0;
      const expected = expectedTurnMinutes(history, table.seatingCapacity);
      return Math.max(MIN_REMAINING_MINUTES, Math.ceil(expected - elapsed));
    }
  }
}

/**
 * Estimated wait per walk-in, serving the queue first come, first served. Each
 * party takes the table that frees up soonest, which then stays busy for one turn.
 * A null value means no table can seat the party.
 */
export function estimateWaitMinutes(
  queue: readonly Reservation[],
  tables: readonly RestaurantTable[],
  reservations: readonly Reservation[],
  history: readonly TurnSample[],
  now: Date,
): Record<Id, number | null> {
  const freeAt = tables
    .filter((t) => !t.mergedParentTableId)
    .map((table) => ({ table, minutes: minutesUntilFree(table, history, now) }));
  const result: Record<Id, number | null> = {};
  const fifo = [...queue].sort((a, b) => a.reservationTime.localeCompare(b.reservationTime));
  for (const party of fifo) {
    const turn = expectedTurnMinutes(history, party.partySize);
    let chosen: (typeof freeAt)[number] | null = null;
    let chosenMinutes = Infinity;
    for (const slot of freeAt) {
      if (slot.table.seatingCapacity < party.partySize) continue;
      let start = slot.minutes;
      // Skip past bookings that would overlap this party's turn. Each pass moves
      // beyond every current clash, so the loop always terminates.
      for (;;) {
        const clashes = conflicts(slot.table.id, reservations, now, now.getTime() + start * MINUTE, turn, party.id);
        if (clashes.length === 0) break;
        start = Math.ceil(Math.max(...clashes.map(
          (r) => (new Date(r.reservationTime).getTime() - now.getTime()) / MINUTE + r.durationMinutes)));
      }
      const smaller = chosen && start === chosenMinutes &&
        slot.table.seatingCapacity < chosen.table.seatingCapacity;
      if (start < chosenMinutes || smaller) {
        chosen = slot;
        chosenMinutes = start;
      }
    }
    if (!chosen) {
      result[party.id] = null;
      continue;
    }
    result[party.id] = chosenMinutes;
    chosen.minutes = chosenMinutes + turn;
  }
  return result;
}
