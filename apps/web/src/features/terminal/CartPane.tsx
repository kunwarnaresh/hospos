import { formatMoney, suggestUpsell, type BillTotals, type Id, type OrderLine, type OrderSource } from '@hospos/shared';
import { Minus, Percent, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { OrderTarget } from '@hospos/domain';
import { act, usePos } from '@/store/posStore';
import { linesOf, orderTotals, tableLabel } from '@hospos/domain';
import { CustomerLookup } from './CustomerLookup';

export const NOTE_CHIPS = ['Less Spicy', 'Jain', 'Extra Hot', 'Pack Separate', 'No Onion'];

const ORDER_TYPES: Array<{ id: OrderSource; label: string }> = [
  { id: 'DINE_IN', label: 'Dine-In' },
  { id: 'TAKEAWAY', label: 'Takeaway' },
  { id: 'DIRECT_DELIVERY', label: 'Delivery' },
  { id: 'SWIGGY', label: 'Swiggy' },
  { id: 'ZOMATO', label: 'Zomato' },
];

interface Props {
  orderId: Id | null;
  target: OrderTarget;
  orderType: OrderSource;
  onOrderType: (type: OrderSource) => void;
  onSuggest: (itemId: Id) => void;
  canSell: (itemId: Id) => boolean;
  suggestedPrice: (itemId: Id) => number;
  onDiscount: (target: { orderId: Id } | { lineId: Id }) => void;
  onVoid: (lineId: Id) => void;
  onSendKot: () => void;
  onPrintBill: () => void;
  onSettle: () => void;
  onCancel: () => void;
}

function CartLine({ line, expanded, locked, currency, onToggle, onDiscount, onVoid }: {
  line: OrderLine; expanded: boolean; locked: boolean; currency: string;
  onToggle: () => void; onDiscount: () => void; onVoid: () => void;
}) {
  const [customNote, setCustomNote] = useState('');
  const pending = line.itemStatus === 'PENDING_KOT';
  const cancelled = line.itemStatus === 'CANCELLED';
  const modifiers = line.selectedModifiers.map((m) => m.optionName).join(', ');

  return (
    <li className={cn('border-b border-line py-2', cancelled && 'opacity-50')} data-testid={`line-${line.itemNameSnapshot}`}>
      {/* In a narrow cart the name takes its own row so it is never cut to a few letters. */}
      <div className="flex flex-wrap items-center justify-end gap-x-2">
        <button type="button" className="min-h-11 min-w-0 flex-1 basis-full text-left @xs:basis-0" onClick={onToggle} aria-expanded={expanded}
          disabled={cancelled || locked}>
          <span className={cn('block truncate text-sm font-semibold', cancelled && 'line-through')}>{line.itemNameSnapshot}</span>
          <span className="block truncate text-xs text-muted">
            {formatMoney(line.unitPricePaise, currency)}
            {modifiers && ` · ${modifiers}`}
            {line.discount && ` · −${line.discount.type === 'PERCENT' ? `${line.discount.value / 100}%` : formatMoney(line.discount.value, currency)}`}
            {!pending && ` · ${cancelled ? 'void' : 'sent'}`}
          </span>
          {line.specialCookingNotes.length > 0 && <span className="block truncate text-xs text-busy">{line.specialCookingNotes.join(', ')}</span>}
        </button>
        {pending && !locked ? (
          <div className="flex items-center">
            <Button size="icon" aria-label={`Decrease ${line.itemNameSnapshot}`} onClick={() => act('changeQuantity', { lineId: line.id, delta: -1 })}>
              {line.quantity === 1 ? <Trash2 className="size-4" /> : <Minus className="size-4" />}
            </Button>
            <output className="w-7 text-center font-bold">{line.quantity}</output>
            <Button size="icon" aria-label={`Increase ${line.itemNameSnapshot}`} onClick={() => act('changeQuantity', { lineId: line.id, delta: 1 })}>
              <Plus className="size-4" />
            </Button>
          </div>
        ) : (
          <span className="px-2 font-bold">× {line.quantity}</span>
        )}
        <span className="w-16 text-right text-sm font-bold tabular-nums">{formatMoney(line.unitPricePaise * line.quantity, currency)}</span>
      </div>
      {expanded && !cancelled && !locked && (
        <div className="mt-1 space-y-1.5">
          {pending && (
            <>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Cooking notes">
                {NOTE_CHIPS.map((note) => (
                  <Button key={note} size="sm" className="rounded-full text-xs" active={line.specialCookingNotes.includes(note)}
                    onClick={() => act('toggleNote', { lineId: line.id, note })}>{note}</Button>
                ))}
              </div>
              <form className="flex gap-1.5" onSubmit={(e) => {
                e.preventDefault();
                if (act('toggleNote', { lineId: line.id, note: customNote }).ok) setCustomNote('');
              }}>
                <Input aria-label="Custom cooking note" placeholder="Other note" value={customNote} maxLength={80}
                  onChange={(e) => setCustomNote(e.target.value)} />
                <Button type="submit" disabled={!customNote.trim()}>Add</Button>
              </form>
            </>
          )}
          <div className="flex gap-1.5">
            <Button size="sm" onClick={onDiscount}><Percent className="size-4" />Item discount</Button>
            {!pending && <Button size="sm" variant="danger" onClick={onVoid}>Void item</Button>}
          </div>
        </div>
      )}
    </li>
  );
}

/** A keyboard shortcut inside a button label; the leading space keeps the name "Print Bill (F4)". */
function Key({ children }: { children: string }) {
  return <span className="text-[11px] font-medium opacity-70"> ({children})</span>;
}

function Totals({ totals, currency }: { totals: BillTotals; currency: string }) {
  const rows: Array<[string, number]> = [
    ['Subtotal', totals.subtotalPaise],
    ['Discount', -totals.discountPaise],
    ['Packaging', totals.packagingPaise],
    ['Service charge', totals.serviceChargePaise],
    ['CGST', totals.cgstPaise],
    ['SGST', totals.sgstPaise],
    ['IGST', totals.igstPaise],
    ['VAT', totals.vatPaise],
    ['Round off', totals.roundOffPaise],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 text-xs text-muted">
      {rows.filter(([label, v]) => v !== 0 || label === 'Subtotal').map(([label, value]) => (
        <div key={label} className="flex justify-between" data-testid={`total-${label}`}>
          <dt>{label}</dt>
          <dd className="tabular-nums">{value < 0 ? '−' : ''}{formatMoney(Math.abs(value), currency)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CartPane(props: Props) {
  const { orderId, target, orderType, onOrderType, canSell, suggestedPrice } = props;
  const data = usePos((s) => s.data);
  const [expandedId, setExpandedId] = useState<Id | null>(null);
  const order = orderId ? data.orders[orderId] : undefined;
  const lines = orderId ? linesOf(data, orderId) : [];
  const totals = orderTotals(data, orderId ?? '');
  const currency = data.outlet.currency;
  const locked = order?.status === 'BILLED';
  const hasItems = lines.some((l) => l.itemStatus !== 'CANCELLED');
  const hasPending = lines.some((l) => l.itemStatus === 'PENDING_KOT');
  // Nothing the kitchen is still working on, so the whole order can be dropped.
  const cancellable = !!order && !locked &&
    lines.every((l) => l.itemStatus === 'PENDING_KOT' || l.itemStatus === 'CANCELLED');
  const suggestion = locked ? null : suggestUpsell(
    data.history, lines.filter((l) => l.itemStatus !== 'CANCELLED').map((l) => l.menuItemId), canSell);
  const suggested = suggestion ? data.items[suggestion.itemId] : undefined;
  const pax = order?.paxCount ?? 1;

  const setPax = (next: number) => {
    const opened = orderId ? { ok: true as const, value: orderId } : act('openOrder', { target, paxCount: next });
    if (opened.ok) act('setPax', { orderId: opened.value, paxCount: next });
  };

  return (
    <aside aria-label="Cart" className="@container flex min-h-0 flex-col border-l border-line bg-surface max-md:flex-1 max-md:overflow-y-auto max-md:border-l-0 short:overflow-y-auto">
      <div className="space-y-2 border-b border-line p-2">
        <div className="grid grid-cols-5 gap-1" role="group" aria-label="Order type">
          {ORDER_TYPES.map((t) => (
            <Button key={t.id} size="sm" className="px-1 text-xs" active={orderType === t.id} disabled={locked} onClick={() => onOrderType(t.id)}>{t.label}</Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-lg bg-surface-2 px-2 py-1 text-sm font-extrabold" data-testid="table-badge">
            {'tableId' in target ? tableLabel(data, target.tableId) : 'Counter'}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{order ? order.invoiceNumber ?? order.channelOrderRef ?? order.offlineRef : 'New order'}</span>
          <div className="flex items-center" role="group" aria-label="Guests">
            <Button size="icon" aria-label="Fewer guests" disabled={locked || pax <= 1} onClick={() => setPax(pax - 1)}><Minus className="size-4" /></Button>
            <output className="w-12 text-center text-sm font-bold">{pax} pax</output>
            <Button size="icon" aria-label="More guests" disabled={locked} onClick={() => setPax(pax + 1)}><Plus className="size-4" /></Button>
          </div>
        </div>
        <CustomerLookup orderId={orderId} target={target} locked={!!locked} />
        {locked && order && (
          <div role="status" className="flex items-center justify-between rounded-lg border border-bill bg-bill/10 p-2 text-sm">
            <span>Bill printed. Editing is locked.</span>
            <Button size="sm" onClick={() => act('reopenBill', { orderId: order.id })}>Reopen bill</Button>
          </div>
        )}
      </div>

      <ul className="min-h-24 flex-1 overflow-y-auto px-2" aria-label="Order items">
        {lines.map((line) => (
          <CartLine key={line.id} line={line} currency={currency} locked={!!locked} expanded={expandedId === line.id}
            onToggle={() => setExpandedId(expandedId === line.id ? null : line.id)}
            onDiscount={() => props.onDiscount({ lineId: line.id })}
            onVoid={() => props.onVoid(line.id)} />
        ))}
        {lines.length === 0 && <li className="p-6 text-center text-sm text-muted">Tap an item to start the order.</li>}
      </ul>

      <div className="space-y-2 border-t border-line p-2">
        {suggestion && suggested && (
          <button type="button" data-testid="upsell" onClick={() => props.onSuggest(suggested.id)}
            className="flex w-full items-center gap-2 rounded-lg short:hidden border border-dashed border-line px-2 py-2 text-left text-xs text-muted hover:border-muted hover:text-fg">
            <Plus className="size-4 shrink-0" />
            <span>
              Pairs well: <b>{suggested.name}</b> (+{formatMoney(suggestedPrice(suggested.id), currency)}) —{' '}
              {Math.round(suggestion.coOrderRate * 100)}% co-order rate
            </span>
          </button>
        )}
        <Totals totals={totals} currency={currency} />
        <div className="flex items-center justify-between">
          <Button size="sm" disabled={!order || !hasItems || locked} onClick={() => order && props.onDiscount({ orderId: order.id })}>
            <Percent className="size-4" />{order?.billDiscount ? order.billDiscount.reason : 'Coupon / Discount'}
          </Button>
          {cancellable && <Button size="sm" variant="ghost" onClick={props.onCancel}>Cancel order</Button>}
          <p className="text-2xl font-black tabular-nums" data-testid="grand-total">{formatMoney(totals.grandTotalPaise, currency)}</p>
        </div>
        {/* Only the next step is orange: send new items to the kitchen, otherwise take payment. */}
        <div className="grid grid-cols-3 gap-1.5 max-md:sticky max-md:bottom-0 max-md:rounded-lg max-md:bg-bg short:sticky short:bottom-0 short:rounded-lg short:bg-bg">
          <Button size="lg" variant={hasPending && !locked ? 'primary' : 'default'} className="flex-col gap-0 px-1 text-sm leading-tight"
            disabled={!hasPending || locked} onClick={props.onSendKot}>Save & Send KOT<Key>F2</Key></Button>
          <Button size="lg" className="flex-col gap-0 px-1 text-sm leading-tight" disabled={!hasItems} onClick={props.onPrintBill}>Print Bill<Key>F4</Key></Button>
          <Button size="lg" variant={hasItems && (!hasPending || locked) ? 'primary' : 'default'} className="flex-col gap-0 px-1 text-sm leading-tight"
            disabled={!hasItems} onClick={props.onSettle}>Settle & Pay<Key>F8</Key></Button>
        </div>
      </div>
    </aside>
  );
}
