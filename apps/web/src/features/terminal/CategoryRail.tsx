import type { MenuCategory } from '@hospos/shared';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { MenuFilters } from './filters';

interface Props {
  categories: MenuCategory[];
  filters: MenuFilters;
  onChange: (patch: Partial<MenuFilters>) => void;
}

export function CategoryRail({ categories, filters, onChange }: Props) {
  const chips = [
    { label: 'Veg Only', active: filters.diet === 'VEG', patch: { diet: filters.diet === 'VEG' ? 'ANY' : 'VEG' } },
    { label: 'Non-Veg', active: filters.diet === 'NON_VEG', patch: { diet: filters.diet === 'NON_VEG' ? 'ANY' : 'NON_VEG' } },
    { label: 'Bestsellers', active: filters.bestsellersOnly, patch: { bestsellersOnly: !filters.bestsellersOnly } },
    { label: 'Out of Stock', active: filters.outOfStockOnly, patch: { outOfStockOnly: !filters.outOfStockOnly } },
  ] as const;

  return (
    <nav aria-label="Menu categories" className="flex min-h-0 flex-col gap-3 overflow-y-auto border-r border-line bg-surface p-2 max-md:shrink-0 max-md:flex-row max-md:overflow-x-auto max-md:border-b max-md:border-r-0">
      <div className="flex flex-col gap-1.5 max-md:flex-row">
        {/* Same selected marker as the admin sections, so the list stays lighter than the menu. */}
        {[{ id: 'ALL', name: 'All Items' }, ...categories].map((c) => {
          const selected = !filters.query && filters.categoryId === c.id;
          return (
            <Button key={c.id} variant="ghost" aria-pressed={selected}
              className={cn('justify-start px-3 text-left text-sm md:w-full max-md:shrink-0 max-md:whitespace-nowrap',
                selected && 'bg-surface-2 text-fg md:shadow-[inset_3px_0_0_var(--brand)] max-md:shadow-[inset_0_-2px_0_var(--brand)]')}
              onClick={() => onChange({ categoryId: c.id, query: '' })}>
              {c.name}
            </Button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5 border-t border-line pt-3 max-md:flex-nowrap max-md:items-center max-md:border-l max-md:border-t-0 max-md:pl-3 max-md:pt-0" role="group" aria-label="Filters">
        {chips.map((chip) => (
          <Button key={chip.label} size="sm" className="rounded-full px-2.5 text-xs max-md:shrink-0 max-md:whitespace-nowrap" active={chip.active} onClick={() => onChange(chip.patch)}>
            {chip.label}
          </Button>
        ))}
      </div>
    </nav>
  );
}
