import { businessDate, estimateWaitMinutes, type Reservation, type ReservationType } from '@hospos/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { useNow } from '@/lib/hooks';
import { cn, formatDay, formatTime } from '@/lib/utils';
import { isDue } from '@hospos/domain';
import { act, usePos } from '@/store/posStore';
import { liveTables, tableLabel } from '@hospos/domain';
import { useUi } from '@/store/uiStore';

function seat(r: Reservation) {
  const result = act('seatReservation', { reservationId: r.id });
  if (result.ok) {
    const label = tableLabel(usePos.getState().data, result.value.tableId);
    useUi.getState().toast('success', `${r.guestName} seated at ${label}.`);
  }
}

function AddGuest({ onDone }: { onDone: () => void }) {
  const tables = usePos((s) => s.data.tables);
  const [type, setType] = useState<ReservationType>('WALK_IN_WAITLIST');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (key: string) => String(form.get(key) ?? '');
    const when = text('when');
    const result = act('createReservation', {
      type,
      guestName: text('name'),
      guestPhone: text('phone'),
      partySize: Number(text('party')),
      reservationTime: when ? new Date(when).toISOString() : undefined,
      assignedTableId: text('table') || null,
      specialRequests: text('requests'),
    });
    if (!result.ok) return;
    useUi.getState().toast('success', type === 'ADVANCE_BOOKING'
      ? `Booking saved for ${text('name').trim()}.`
      : `${text('name').trim()} added to the queue.`);
    onDone();
  };

  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg border border-line p-2">
      <div className="grid grid-cols-2 gap-2">
        <Button size="sm" active={type === 'WALK_IN_WAITLIST'} onClick={() => setType('WALK_IN_WAITLIST')}>Walk-in</Button>
        <Button size="sm" active={type === 'ADVANCE_BOOKING'} onClick={() => setType('ADVANCE_BOOKING')}>Booking</Button>
      </div>
      <Input name="name" placeholder="Guest name" aria-label="Guest name" maxLength={80} required />
      <div className="grid grid-cols-[1fr_5rem] gap-2">
        <Input name="phone" placeholder="Phone" aria-label="Guest phone" inputMode="tel" maxLength={20} required />
        <Input name="party" type="number" min={1} max={500} defaultValue={2} aria-label="Party size" required />
      </div>
      {type === 'ADVANCE_BOOKING' && (
        <>
          <Input name="when" type="datetime-local" aria-label="Booking time" required />
          <Select name="table" aria-label="Table" defaultValue="">
            <option value="">No table yet</option>
            {Object.values(tables).filter((t) => !t.isArchived).map((t) => <option key={t.id} value={t.id}>{t.tableNumber} · {t.seatingCapacity} seats</option>)}
          </Select>
        </>
      )}
      <Input name="requests" placeholder="Special requests" aria-label="Special requests" maxLength={200} />
      <Button type="submit" variant="primary" className="w-full">Add guest</Button>
    </form>
  );
}

export function ReservationDock() {
  const data = usePos((s) => s.data);
  const now = useNow();
  const [adding, setAdding] = useState(false);
  const all = Object.values(data.reservations);
  const isOpen = (r: Reservation) => r.status === 'PENDING' || r.status === 'CONFIRMED';
  const queue = all.filter((r) => r.reservationType === 'WALK_IN_WAITLIST' && isOpen(r))
    .sort((a, b) => a.reservationTime.localeCompare(b.reservationTime));
  const today = businessDate(now.toISOString(), data.outlet.timezone);
  const bookings = all
    .filter((r) => r.reservationType === 'ADVANCE_BOOKING' && businessDate(r.reservationTime, data.outlet.timezone) >= today)
    .sort((a, b) => a.reservationTime.localeCompare(b.reservationTime));
  const waits = estimateWaitMinutes(queue, liveTables(data), all, data.turnHistory, now);

  return (
    <aside aria-label="Reservations and waitlist" className="wrap-anywhere flex w-80 shrink-0 flex-col gap-4 overflow-y-auto border-l border-line bg-surface p-3 max-sm:w-full max-sm:border-l-0">
      <Button variant={adding ? 'outline' : 'primary'} onClick={() => setAdding(!adding)}>{adding ? 'Close form' : 'Add guest'}</Button>
      {adding && <AddGuest onDone={() => setAdding(false)} />}

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase text-muted">Walk-in queue ({queue.length})</h2>
        {queue.length === 0 && <p className="text-sm text-muted">Nobody is waiting.</p>}
        <ul className="space-y-2">
          {queue.map((r) => {
            const wait = waits[r.id];
            return (
              <li key={r.id} className="rounded-lg border border-line p-2" data-testid={`waitlist-${r.guestName}`}>
                <div className="flex justify-between gap-2">
                  <p className="font-semibold">{r.guestName} · {r.partySize}</p>
                  <p className={cn('text-sm font-bold', wait === 0 ? 'text-ok' : 'text-busy')}>
                    {wait === null || wait === undefined ? 'Merge needed' : wait === 0 ? 'Table ready' : `~${wait} min`}
                  </p>
                </div>
                <p className="text-xs text-muted">Waiting since {formatTime(r.reservationTime)}{r.specialRequests && ` · ${r.specialRequests}`}</p>
                <div className="mt-2 flex gap-2">
                  <Button size="sm" variant="success" className="flex-1" onClick={() => seat(r)}>Seat at Best-Fit Table</Button>
                  <Button size="sm" variant="ghost" onClick={() => act('setReservationStatus', { reservationId: r.id, status: 'CANCELLED' })}>Remove</Button>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2 className="mb-2 text-sm font-bold uppercase text-muted">Upcoming bookings</h2>
        {bookings.length === 0 && <p className="text-sm text-muted">No upcoming bookings.</p>}
        <ol className="space-y-2 border-l-2 border-held pl-3">
          {bookings.map((r) => (
            <li key={r.id} className={cn('rounded-lg border border-line p-2', !isOpen(r) && 'opacity-50')}>
              <p className="text-sm font-bold">
                {businessDate(r.reservationTime, data.outlet.timezone) !== today && `${formatDay(r.reservationTime)}, `}
                {formatTime(r.reservationTime)} · {r.guestName} · {r.partySize}
              </p>
              <p className="text-xs text-muted">
                {r.assignedTableId ? `Table ${data.tables[r.assignedTableId]?.tableNumber}` : 'Table not assigned'} · {r.status.replace('_', ' ').toLowerCase()}
                {r.specialRequests && ` · ${r.specialRequests}`}
              </p>
              {isOpen(r) && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {isDue(r.reservationTime, now) && <Button size="sm" variant="success" onClick={() => seat(r)}>Seat</Button>}
                  {r.status === 'PENDING' && <Button size="sm" onClick={() => act('setReservationStatus', { reservationId: r.id, status: 'CONFIRMED' })}>Confirm</Button>}
                  {isDue(r.reservationTime, now) && (
                    <Button size="sm" variant="ghost" onClick={() => act('setReservationStatus', { reservationId: r.id, status: 'NO_SHOW' })}>No-show</Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => act('setReservationStatus', { reservationId: r.id, status: 'CANCELLED' })}>Cancel</Button>
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>
    </aside>
  );
}
