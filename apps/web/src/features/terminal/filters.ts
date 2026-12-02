import type { DietaryType, Id, MenuItem } from '@hospos/shared';

export interface MenuFilters {
  categoryId: Id | 'ALL';
  diet: 'ANY' | 'VEG' | 'NON_VEG';
  bestsellersOnly: boolean;
  outOfStockOnly: boolean;
  query: string;
}

export const DEFAULT_FILTERS: MenuFilters = {
  categoryId: 'ALL', diet: 'ANY', bestsellersOnly: false, outOfStockOnly: false, query: '',
};

const VEGETARIAN: ReadonlySet<DietaryType> = new Set(['VEG', 'VEGAN', 'JAIN']);

export const isVegetarian = (type: DietaryType) => VEGETARIAN.has(type);

/** A search looks across every category so the cashier never has to switch first. */
export function filterItems(
  items: readonly MenuItem[], filters: MenuFilters, bestsellers: ReadonlySet<Id>, isOut: (item: MenuItem) => boolean,
): MenuItem[] {
  const query = filters.query.trim().toLowerCase();
  return items.filter((item) =>
    (query
      ? item.name.toLowerCase().includes(query) || item.itemCode.toLowerCase().startsWith(query)
      : filters.categoryId === 'ALL' || item.categoryId === filters.categoryId) &&
    (filters.diet === 'ANY' || isVegetarian(item.dietaryType) === (filters.diet === 'VEG')) &&
    (!filters.bestsellersOnly || bestsellers.has(item.id)) &&
    (!filters.outOfStockOnly || isOut(item)));
}
