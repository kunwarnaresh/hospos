import type { BasketHistory, Id, InventoryItem, MenuItem, RecipeLine } from './types';

export interface UpsellSuggestion {
  itemId: Id;
  /** The cart item that this suggestion pairs with. */
  anchorItemId: Id;
  /** Share of baskets containing the anchor that also contain the suggestion (0..1). */
  coOrderRate: number;
  supportingBaskets: number;
}

/**
 * Market-basket co-occurrence over the restaurant's own order history.
 * Suggests the item most often bought together with something already in the cart.
 */
export function suggestUpsell(
  history: readonly BasketHistory[],
  cartItemIds: readonly Id[],
  isSellable: (itemId: Id) => boolean,
  options: { minSupport?: number; minRate?: number } = {},
): UpsellSuggestion | null {
  const minSupport = options.minSupport ?? 5;
  const minRate = options.minRate ?? 0.2;
  const cart = new Set(cartItemIds);
  let best: UpsellSuggestion | null = null;

  for (const anchor of cart) {
    let anchorCount = 0;
    const pairCounts = new Map<Id, number>();
    for (const basket of history) {
      const items = new Set(basket.itemIds);
      if (!items.has(anchor)) continue;
      anchorCount += 1;
      for (const other of items) {
        if (!cart.has(other)) pairCounts.set(other, (pairCounts.get(other) ?? 0) + 1);
      }
    }
    for (const [itemId, together] of pairCounts) {
      if (together < minSupport || !isSellable(itemId)) continue;
      const coOrderRate = together / anchorCount;
      if (coOrderRate < minRate) continue;
      if (
        !best || coOrderRate > best.coOrderRate ||
        (coOrderRate === best.coOrderRate && together > best.supportingBaskets)
      ) {
        best = { itemId, anchorItemId: anchor, coOrderRate, supportingBaskets: together };
      }
    }
  }
  return best;
}

function countItems(history: readonly BasketHistory[]): Array<[Id, number]> {
  const counts = new Map<Id, number>();
  for (const basket of history) {
    for (const id of basket.itemIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function bestsellerIds(history: readonly BasketHistory[], limit = 6): Set<Id> {
  return new Set(countItems(history).slice(0, limit).map(([id]) => id));
}

export function favouriteItemId(history: readonly BasketHistory[], customerId: Id): Id | null {
  return countItems(history.filter((b) => b.customerId === customerId))[0]?.[0] ?? null;
}

/** Stock consumed by `quantity` portions with the given variant selections. */
export function recipeConsumption(
  recipe: readonly RecipeLine[], menuItemId: Id, optionIds: readonly Id[], quantity: number,
): Map<Id, number> {
  const usage = new Map<Id, number>();
  for (const line of recipe) {
    if (line.menuItemId !== menuItemId) continue;
    if (line.variantId !== null && !optionIds.includes(line.variantId)) continue;
    const amount = line.quantityRequired * (1 + line.wastagePercent / 100) * quantity;
    usage.set(line.inventoryItemId, (usage.get(line.inventoryItemId) ?? 0) + amount);
  }
  return usage;
}

export interface StockLevel {
  /** Portions of the base recipe that can still be made; null when not tracked. */
  servings: number | null;
  isLow: boolean;
  isOut: boolean;
}

export function stockLevel(
  item: MenuItem,
  recipe: readonly RecipeLine[],
  inventory: Readonly<Record<Id, InventoryItem>>,
  now: Date,
  lowThreshold = 5,
): StockLevel {
  const blocked = !item.isAvailable ||
    (item.outOfStockUntil !== null && new Date(item.outOfStockUntil) > now);
  const usage = recipeConsumption(recipe, item.id, [], 1);
  let servings: number | null = null;
  let belowReorder = false;
  for (const [inventoryId, perPortion] of usage) {
    const stock = inventory[inventoryId];
    if (!stock || perPortion <= 0) continue;
    // The epsilon absorbs binary floating point error on 3-decimal quantities.
    const possible = Math.max(0, Math.floor(stock.currentStock / perPortion + 1e-9));
    servings = servings === null ? possible : Math.min(servings, possible);
    if (stock.currentStock <= stock.reorderLevel) belowReorder = true;
  }
  const isOut = blocked || servings === 0;
  return {
    servings,
    isOut,
    isLow: !isOut && (belowReorder || (servings !== null && servings <= lowThreshold)),
  };
}
