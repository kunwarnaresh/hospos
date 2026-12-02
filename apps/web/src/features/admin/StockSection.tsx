import { onOrder } from '@hospos/domain';
import {
  formatMoney, UNITS_OF_MEASURE, type InventoryItem, type RecipeLine, type StockMovementKind, type UnitOfMeasure,
} from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { formatDay, formatTime } from '@/lib/utils';
import { act, usePos } from '@/store/posStore';
import { ConfirmButton, DataTable, FormDialog, fromHundredths, saved, Section, toHundredths, toNumber } from './ui';

export function StockSection() {
  const data = usePos((s) => s.data);
  const [stock, setStock] = useState<InventoryItem | 'new' | null>(null);
  const [recipeItemId, setRecipeItemId] = useState('');
  const [ingredient, setIngredient] = useState<RecipeLine | 'new' | null>(null);
  const [adjusting, setAdjusting] = useState<InventoryItem | null>(null);
  const [counting, setCounting] = useState(false);
  const movements = Object.values(data.stockMovements).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200);
  const inventory = Object.values(data.inventory).sort((a, b) => a.name.localeCompare(b.name));
  const dishes = Object.values(data.items).filter((i) => !i.isArchived).sort((a, b) => a.name.localeCompare(b.name));
  const dish = dishes.find((i) => i.id === recipeItemId) ?? dishes[0];
  // Lines tied to one option are managed with that option, not here.
  const recipe = data.recipe.filter((r) => r.menuItemId === dish?.id && r.variantId === null);
  const editedStock = stock && stock !== 'new' ? stock : null;
  const editedIngredient = ingredient && ingredient !== 'new' ? ingredient : null;

  return (
    <div className="space-y-8">
      <Section title="Stock items" hint="Selling a dish takes its recipe out of stock when the kitchen ticket is sent."
        action={
          <div className="flex flex-wrap gap-2">
            <Button disabled={inventory.length === 0} onClick={() => setCounting(true)}>Count stock</Button>
            <Button variant="primary" onClick={() => setStock('new')}>Add stock item</Button>
          </div>
        }>
        <DataTable
          label="Stock items" rows={inventory} rowKey={(i) => i.id} empty="No stock items yet." search={(i) => `${i.name} ${i.sku}`}
          columns={[
            { header: 'Code', cell: (i) => i.sku },
            { header: 'Name', cell: (i) => i.name },
            { header: 'In stock', numeric: true, cell: (i) => (
              <span className={i.currentStock <= i.reorderLevel ? 'font-bold text-busy' : undefined}>{i.currentStock} {i.unitOfMeasure.toLowerCase()}</span>
            ) },
            { header: 'Reorder at', numeric: true, cell: (i) => i.reorderLevel },
            { header: 'On order', numeric: true, cell: (i) => onOrder(data, i.id) || '—' },
            { header: 'Cost per unit', numeric: true, cell: (i) => formatMoney(i.avgCostPerUnitPaise, data.outlet.currency) },
          ]}
          actions={(i) => (
            <>
              <Button size="sm" aria-label={`Edit ${i.name}`} onClick={() => setStock(i)}>Edit</Button>
              <Button size="sm" aria-label={`Waste or adjust ${i.name}`} onClick={() => setAdjusting(i)}>Waste / adjust</Button>
              <ConfirmButton label="Remove" name={i.name} title={`Remove ${i.name}?`} confirmLabel="Remove stock item"
                message="It is also taken out of every recipe." onConfirm={() => act('removeInventory', { id: i.id })} />
            </>
          )}
        />
      </Section>

      <Section title="Recipes" hint="The ingredients used by one portion."
        action={<Button variant="primary" disabled={!dish || inventory.length === 0} onClick={() => setIngredient('new')}>Add ingredient</Button>}>
        <Select className="max-w-sm" aria-label="Recipe for" value={dish?.id ?? ''} onChange={(e) => setRecipeItemId(e.target.value)}>
          {dishes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </Select>
        <DataTable
          label="Ingredients" rows={recipe} rowKey={(r) => r.id} empty="No recipe. Stock is not tracked for this dish."
          columns={[
            { header: 'Ingredient', cell: (r) => data.inventory[r.inventoryItemId]?.name },
            { header: 'Quantity', numeric: true, cell: (r) => `${r.quantityRequired} ${data.inventory[r.inventoryItemId]?.unitOfMeasure.toLowerCase()}` },
            { header: 'Wastage', numeric: true, cell: (r) => `${r.wastagePercent}%` },
          ]}
          actions={(r) => {
            const name = data.inventory[r.inventoryItemId]?.name ?? 'ingredient';
            return (
              <>
                <Button size="sm" aria-label={`Edit ${name}`} onClick={() => setIngredient(r)}>Edit</Button>
                <ConfirmButton label="Remove" name={name} title={`Remove ${name} from the recipe?`} confirmLabel="Remove ingredient"
                  message="Stock is no longer taken for it." onConfirm={() => act('removeRecipeLine', { id: r.id })} />
              </>
            );
          }}
        />
      </Section>

      <Section title="Stock history" hint="Deliveries, wastage, corrections and counts, newest first. Sales are taken through the recipes and are not listed.">
        <DataTable
          label="Stock history" rows={movements} rowKey={(m) => m.id} empty="Nothing recorded yet."
          search={(m) => `${data.inventory[m.inventoryItemId]?.name ?? ''} ${m.reason} ${m.invoiceRef} ${KIND_LABELS[m.kind]}`}
          columns={[
            { header: 'When', cell: (m) => `${formatDay(m.at)} ${formatTime(m.at)}` },
            { header: 'Item', cell: (m) => data.inventory[m.inventoryItemId]?.name ?? 'Removed item' },
            { header: 'Type', cell: (m) => KIND_LABELS[m.kind] },
            { header: 'Change', numeric: true, cell: (m) => (
              <span className={m.quantityChange < 0 ? 'text-dirty' : 'text-ok'}>{m.quantityChange > 0 ? '+' : ''}{m.quantityChange}</span>
            ) },
            { header: 'After', numeric: true, cell: (m) => m.stockAfter },
            { header: 'Value', numeric: true, cell: (m) => formatMoney(Math.round(Math.abs(m.quantityChange) * m.unitCostPaise), data.outlet.currency) },
            { header: 'Details', cell: (m) => [
              m.supplierId && data.suppliers[m.supplierId]?.name, m.invoiceRef && `Bill ${m.invoiceRef}`, m.reason,
              data.staff[m.staffId]?.fullName,
            ].filter(Boolean).join(' · ') },
          ]}
        />
      </Section>

      {adjusting && (
        <FormDialog
          title={`Waste or adjust ${adjusting.name}`}
          fields={[
            { name: 'kind', label: 'What happened', type: 'select', options: [
              { value: 'WASTAGE', label: 'Wasted, spoiled or spilled' },
              { value: 'ADJUSTMENT', label: 'Correction (add or remove)' },
            ] },
            { name: 'quantity', label: `Quantity (${adjusting.unitOfMeasure.toLowerCase()})`, type: 'number',
              hint: `In stock: ${adjusting.currentStock}. For a correction, a minus sign removes stock.` },
            { name: 'reason', label: 'Reason', type: 'text', maxLength: 300 },
          ]}
          initial={{ kind: 'WASTAGE', quantity: '', reason: '' }}
          onClose={() => setAdjusting(null)}
          onSubmit={(v) => {
            const amount = toNumber(v.quantity!);
            const kind = v.kind as 'WASTAGE' | 'ADJUSTMENT';
            const result = act('adjustStock', {
              inventoryItemId: adjusting.id, kind, reason: String(v.reason),
              quantityChange: kind === 'WASTAGE' ? -Math.abs(amount) : amount,
            });
            if (result.ok) saved('Stock updated.');
            return result.ok;
          }}
        />
      )}
      {counting && <CountDialog items={inventory} onClose={() => setCounting(false)} />}
      {stock && (
        <FormDialog
          title={editedStock ? `Edit ${editedStock.name}` : 'New stock item'}
          fields={[
            { name: 'name', label: 'Stock name', type: 'text', maxLength: 160 },
            { name: 'sku', label: 'Stock code', type: 'text', maxLength: 64 },
            { name: 'unit', label: 'Unit', type: 'select', options: UNITS_OF_MEASURE.map((u) => ({ value: u, label: u.toLowerCase() })) },
            { name: 'current', label: 'Quantity in stock', type: 'money', hint: 'Enter the counted quantity to correct it. The change is kept in the stock history.' },
            { name: 'reorder', label: 'Reorder level', type: 'money' },
            { name: 'cost', label: 'Cost per unit', type: 'money' },
          ]}
          initial={{
            name: editedStock?.name ?? '', sku: editedStock?.sku ?? '', unit: editedStock?.unitOfMeasure ?? 'KG',
            current: String(editedStock?.currentStock ?? 0), reorder: String(editedStock?.reorderLevel ?? 0),
            cost: fromHundredths(editedStock?.avgCostPerUnitPaise ?? 0),
          }}
          onClose={() => setStock(null)}
          onSubmit={(v) => {
            const result = act('saveInventory', {
              id: editedStock?.id, name: String(v.name), sku: String(v.sku), unitOfMeasure: v.unit as UnitOfMeasure,
              currentStock: toNumber(v.current!), reorderLevel: toNumber(v.reorder!), avgCostPerUnitPaise: toHundredths(v.cost!),
            });
            if (result.ok) saved('Stock saved.');
            return result.ok;
          }}
        />
      )}
      {ingredient && dish && (
        <FormDialog
          title={`${editedIngredient ? 'Edit' : 'Add'} ingredient for ${dish.name}`}
          fields={[
            ...(editedIngredient ? [] : [{ name: 'inventoryItemId', label: 'Ingredient', type: 'select' as const, options: inventory.map((i) => ({ value: i.id, label: `${i.name} (${i.unitOfMeasure.toLowerCase()})` })) }]),
            { name: 'quantity', label: 'Quantity per portion', type: 'number' },
            { name: 'wastage', label: 'Wastage (%)', type: 'number' },
          ]}
          initial={{
            inventoryItemId: editedIngredient?.inventoryItemId ?? inventory[0]?.id ?? '',
            quantity: String(editedIngredient?.quantityRequired ?? ''), wastage: String(editedIngredient?.wastagePercent ?? 0),
          }}
          onClose={() => setIngredient(null)}
          onSubmit={(v) => act('saveRecipeLine', {
            menuItemId: dish.id, inventoryItemId: String(v.inventoryItemId),
            quantityRequired: toNumber(v.quantity!), wastagePercent: toNumber(v.wastage!),
          }).ok}
        />
      )}
    </div>
  );
}

const KIND_LABELS: Record<StockMovementKind, string> = {
  OPENING: 'Opening stock', RECEIVED: 'Received', WASTAGE: 'Wastage', ADJUSTMENT: 'Correction', COUNT: 'Count',
};

/** A stock take: type what is on the shelf; only items with a number entered change. */
function CountDialog({ items, onClose }: { items: InventoryItem[]; onClose: () => void }) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  return (
    <Modal open onClose={onClose} title="Count stock" description="Enter what is on the shelf. Items left blank are not changed.">
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        const entered = items.filter((i) => (counts[i.id] ?? '').trim() !== '')
          .map((i) => ({ inventoryItemId: i.id, counted: toNumber(counts[i.id]!) }));
        if (act('countStock', { counts: entered, note }).ok) { saved('Count saved.'); onClose(); }
      }}>
        {items.map((i) => (
          <label key={i.id} className="grid grid-cols-[1fr_7rem] items-center gap-2 text-sm">
            <span>{i.name} <span className="text-xs text-muted">(system: {i.currentStock} {i.unitOfMeasure.toLowerCase()})</span></span>
            <Input aria-label={`Counted ${i.name}`} inputMode="decimal" value={counts[i.id] ?? ''}
              onChange={(e) => setCounts({ ...counts, [i.id]: e.target.value })} />
          </label>
        ))}
        <label className="block text-sm text-muted">Note
          <Input aria-label="Count note" maxLength={300} placeholder="Monthly stock take" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" onClick={onClose}>Cancel</Button>
          <Button size="lg" type="submit" variant="primary">Save count</Button>
        </div>
      </form>
    </Modal>
  );
}
