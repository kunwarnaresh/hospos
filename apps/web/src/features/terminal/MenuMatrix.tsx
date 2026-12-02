import { formatMoney, type Id, type MenuItem, type StockLevel } from '@hospos/shared';
import { Clock, Search } from 'lucide-react';
import type { RefObject } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { DietMark } from './DietMark';

export interface MenuEntry {
  item: MenuItem;
  pricePaise: number;
  stock: StockLevel;
  inCart: number;
  hasOptions: boolean;
}

interface Props {
  entries: MenuEntry[];
  currency: string;
  query: string;
  searchRef: RefObject<HTMLInputElement | null>;
  disabled: boolean;
  onQuery: (query: string) => void;
  onPick: (itemId: Id) => void;
  /** Enter in the search box; returns true when something was added. */
  onSubmit: () => boolean;
}

export function MenuMatrix({ entries, currency, query, searchRef, disabled, onQuery, onPick, onSubmit }: Props) {
  return (
    <section aria-label="Menu" className="flex min-h-0 flex-col max-md:flex-1">
      <form
        className="relative border-b border-line p-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (onSubmit()) onQuery('');
        }}
      >
        <Search className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted" />
        <Input
          ref={searchRef}
          className="pl-10"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onQuery('');
              e.currentTarget.blur();
            }
          }}
          placeholder="Search name or code, or scan barcode  ( / )"
          aria-label="Search menu"
          autoComplete="off"
        />
      </form>
      <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 overflow-y-auto p-2">
        {entries.map(({ item, pricePaise, stock, inCart, hasOptions }) => (
          <li key={item.id}>
            <button
              type="button"
              disabled={disabled || stock.isOut}
              onClick={() => onPick(item.id)}
              data-testid={`item-${item.itemCode}`}
              className={cn(
                'relative flex h-24 w-full flex-col justify-between rounded-xl border bg-surface p-2 text-left hover:border-muted active:scale-[0.98] disabled:opacity-45',
                inCart ? 'border-brand hover:border-brand' : 'border-line',
              )}
            >
              <span className="flex items-start gap-1.5">
                <DietMark type={item.dietaryType} />
                <span className="line-clamp-2 text-sm font-bold leading-tight">{item.name}</span>
              </span>
              {stock.isOut ? (
                <span className="text-xs font-bold text-dirty">Out of stock</span>
              ) : stock.isLow ? (
                <span className="text-xs font-bold text-busy">{stock.servings === null ? 'Low stock' : `Only ${stock.servings} left`}</span>
              ) : hasOptions ? (
                <span className="text-xs text-muted">Options</span>
              ) : null}
              <span className="flex items-end justify-between">
                <span className="font-extrabold">{formatMoney(pricePaise, currency)}</span>
                <span className="flex items-center gap-1 text-xs text-muted"><Clock className="size-3" />{item.prepTimeMinutes}m</span>
              </span>
              {inCart > 0 && (
                <span className="absolute -right-1 -top-1 grid size-6 place-items-center rounded-full bg-brand text-xs font-bold text-brand-fg">{inCart}</span>
              )}
            </button>
          </li>
        ))}
        {entries.length === 0 && <li className="col-span-full p-6 text-center text-muted">No items match.</li>}
      </ul>
    </section>
  );
}
