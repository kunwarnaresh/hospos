import { favouriteItemId, type Id } from '@hospos/shared';
import { UserRound, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { act, usePos } from '@/store/posStore';
import { phoneKey, type OrderTarget } from '@hospos/domain';

export function CustomerLookup({ orderId, target, locked }: { orderId: Id | null; target: OrderTarget; locked: boolean }) {
  const data = usePos((s) => s.data);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const order = orderId ? data.orders[orderId] : undefined;
  const customer = order?.customerId ? data.customers[order.customerId] : undefined;

  const attach = (customerId: Id) => {
    const opened = orderId ? { ok: true as const, value: orderId } : act('openOrder', { target });
    if (opened.ok && act('setCustomer', { orderId: opened.value, customerId }).ok) {
      setPhone('');
      setName('');
    }
  };

  if (customer) {
    const favourite = favouriteItemId(data.history, customer.id);
    return (
      <div className="flex items-start gap-2 rounded-lg bg-surface-2 p-2 text-sm" data-testid="customer-card">
        <UserRound className="mt-0.5 size-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{customer.name} · {customer.loyaltyPoints} pts</p>
          <p className="truncate text-xs text-muted">
            {customer.totalVisits} visits{favourite && ` · Favourite: ${data.items[favourite]?.name}`}
          </p>
        </div>
        {!locked && order && (
          <button type="button" aria-label="Remove customer" className="grid size-8 place-items-center rounded hover:bg-line pointer-coarse:size-11"
            onClick={() => act('setCustomer', { orderId: order.id, customerId: null })}><X className="size-4" /></button>
        )}
      </div>
    );
  }

  const digits = phone.replace(/\D/g, '');
  const match = digits.length >= 7
    ? Object.values(data.customers).find((c) => phoneKey(c.phone) === phoneKey(digits))
    : undefined;

  return (
    <div className="space-y-1.5">
      <Input inputMode="tel" aria-label="Customer phone" placeholder="Customer phone" disabled={locked}
        value={phone} onChange={(e) => setPhone(e.target.value)} />
      {match && (
        <Button size="sm" variant="success" className="w-full" onClick={() => attach(match.id)}>
          Add {match.name} · {match.loyaltyPoints} pts
        </Button>
      )}
      {!match && digits.length >= 10 && (
        <form className="flex gap-1.5" onSubmit={(e) => {
          e.preventDefault();
          const created = act('createCustomer', { name, phone: digits });
          if (created.ok) attach(created.value);
        }}>
          <Input aria-label="New customer name" placeholder="New customer name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" size="sm" className="min-h-11" disabled={!name.trim()}>Save</Button>
        </form>
      )}
    </div>
  );
}
