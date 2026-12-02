import {
  DIETARY_TYPES, formatMoney, KDS_STATIONS, SELECTION_TYPES,
  type DietaryType, type Id, type KdsStation, type MenuCategory, type MenuItem, type ModifierOption,
  type SelectionType,
} from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Select } from '@/components/ui/input';
import { can } from '@hospos/domain';
import { act, usePos } from '@/store/posStore';
import {
  ConfirmButton, DataTable, FormDialog, fromHundredths, saved, Section, toHundredths, toNumber, type Field,
} from './ui';

const words = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, ' ');
const options = <T extends string>(values: readonly T[]) => values.map((v) => ({ value: v, label: words(v) }));
const CHOICE: Record<SelectionType, string> = { SINGLE_MANDATORY: 'Guest must pick one', MULTI_OPTIONAL: 'Optional extras' };

function ItemDialog({ item, categories, onClose }: { item: MenuItem | null; categories: MenuCategory[]; onClose: () => void }) {
  const fields: Field[] = [
    { name: 'name', label: 'Item name', type: 'text', maxLength: 160 },
    { name: 'itemCode', label: 'Item code', type: 'text', maxLength: 64, hint: 'Typed or scanned in the order screen search.' },
    { name: 'categoryId', label: 'Category', type: 'select', options: categories.map((c) => ({ value: c.id, label: c.name })) },
    { name: 'dietaryType', label: 'Food type', type: 'select', options: options(DIETARY_TYPES) },
    { name: 'price', label: 'Price', type: 'money' },
    { name: 'packaging', label: 'Packaging charge (takeaway)', type: 'money' },
    { name: 'tax', label: 'Tax rate (%)', type: 'money', hint: 'GST: 0, 0.25, 3, 5, 18 or 40. Restaurant food is 5.' },
    { name: 'isTaxInclusive', label: 'Price includes tax', type: 'checkbox' },
    { name: 'isStateVat', label: 'State VAT instead of GST (alcohol)', type: 'checkbox' },
    { name: 'hsnCode', label: 'HSN/SAC code', type: 'number', maxLength: 8 },
    { name: 'prep', label: 'Preparation time (minutes)', type: 'number' },
    { name: 'description', label: 'Description', type: 'text', maxLength: 500 },
    { name: 'isAvailable', label: 'Available to sell', type: 'checkbox' },
  ];
  return (
    <FormDialog
      title={item ? `Edit ${item.name}` : 'New menu item'}
      fields={fields}
      initial={{
        name: item?.name ?? '', itemCode: item?.itemCode ?? '', categoryId: item?.categoryId ?? categories[0]?.id ?? '',
        dietaryType: item?.dietaryType ?? 'VEG', price: item ? fromHundredths(item.basePricePaise) : '',
        packaging: fromHundredths(item?.packagingChargePaise ?? 0), tax: fromHundredths(item?.gstRateBps ?? 500),
        isTaxInclusive: item?.isTaxInclusive ?? false, isStateVat: item?.isStateVat ?? false, hsnCode: item?.hsnCode ?? '996331',
        prep: String(item?.prepTimeMinutes ?? 15), description: item?.description ?? '', isAvailable: item?.isAvailable ?? true,
      }}
      onClose={onClose}
      onSubmit={(v) => {
        const result = act('saveItem', {
          id: item?.id, name: String(v.name), itemCode: String(v.itemCode), categoryId: String(v.categoryId),
          dietaryType: v.dietaryType as DietaryType, basePricePaise: toHundredths(v.price!),
          packagingChargePaise: toHundredths(v.packaging!), gstRateBps: toHundredths(v.tax!),
          isTaxInclusive: v.isTaxInclusive === true, isStateVat: v.isStateVat === true, hsnCode: String(v.hsnCode), prepTimeMinutes: toNumber(v.prep!),
          description: String(v.description), isAvailable: v.isAvailable === true,
        });
        if (result.ok) saved(`${String(v.name).trim()} saved.`);
        return result.ok;
      }}
    />
  );
}

function OptionsDialog({ itemId, onClose }: { itemId: Id; onClose: () => void }) {
  const data = usePos((s) => s.data);
  const [editing, setEditing] = useState<ModifierOption | 'new' | null>(null);
  const item = data.items[itemId]!;
  const list = Object.values(data.modifiers).filter((m) => m.menuItemId === itemId)
    .sort((a, b) => a.groupName.localeCompare(b.groupName));
  const current = editing && editing !== 'new' ? editing : null;

  return (
    <Modal open onClose={onClose} title={`Options for ${item.name}`} description="Portions, sizes and add-ons." className="w-[min(96vw,40rem)]">
      <div className="space-y-3">
        <DataTable
          label="Options" rows={list} rowKey={(m) => m.id} empty="This item has no options."
          columns={[
            { header: 'Group', cell: (m) => <>{m.groupName}<span className="block text-xs text-muted">{CHOICE[m.selectionType]}</span></> },
            { header: 'Option', cell: (m) => <>{m.optionName}{m.isDefault && <span className="block text-xs text-muted">Default</span>}</> },
            { header: 'Price change', numeric: true, cell: (m) => `${m.priceDeltaPaise < 0 ? '−' : ''}${formatMoney(Math.abs(m.priceDeltaPaise))}` },
          ]}
          actions={(m) => (
            <>
              <Button size="sm" aria-label={`Edit ${m.optionName}`} onClick={() => setEditing(m)}>Edit</Button>
              <ConfirmButton label="Remove" name={m.optionName} title={`Remove ${m.optionName}?`} confirmLabel="Remove option"
                message="Orders already taken keep this option." onConfirm={() => act('removeModifier', { id: m.id })} />
            </>
          )}
        />
        <Button variant="primary" onClick={() => setEditing('new')}>Add option</Button>
      </div>
      {editing && (
        <FormDialog
          title={current ? `Edit ${current.optionName}` : 'New option'}
          fields={[
            { name: 'groupName', label: 'Group', type: 'text', maxLength: 80, hint: 'For example Portion or Add-ons.' },
            { name: 'optionName', label: 'Option name', type: 'text', maxLength: 80 },
            { name: 'selectionType', label: 'Choice type', type: 'select', options: SELECTION_TYPES.map((v) => ({ value: v, label: CHOICE[v] })) },
            { name: 'delta', label: 'Price change', type: 'text', hint: 'Use a minus sign for a cheaper option.' },
            { name: 'isDefault', label: 'Selected by default', type: 'checkbox' },
          ]}
          initial={{
            groupName: current?.groupName ?? '', optionName: current?.optionName ?? '',
            selectionType: current?.selectionType ?? 'MULTI_OPTIONAL',
            delta: fromHundredths(current?.priceDeltaPaise ?? 0), isDefault: current?.isDefault ?? false,
          }}
          onClose={() => setEditing(null)}
          onSubmit={(v) => act('saveModifier', {
            id: current?.id, menuItemId: itemId, groupName: String(v.groupName), optionName: String(v.optionName),
            selectionType: v.selectionType as SelectionType, priceDeltaPaise: toHundredths(v.delta!), isDefault: v.isDefault === true,
          }).ok}
        />
      )}
    </Modal>
  );
}

export function MenuSection() {
  const data = usePos((s) => s.data);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [item, setItem] = useState<MenuItem | 'new' | null>(null);
  const [optionsFor, setOptionsFor] = useState<Id | null>(null);
  const [category, setCategory] = useState<MenuCategory | 'new' | null>(null);
  const mayEdit = can(data, 'admin.menu');
  const mayToggle = can(data, 'menu.availability');
  const categories = Object.values(data.categories).filter((c) => c.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
  const items = Object.values(data.items)
    .filter((i) => !i.isArchived && (categoryFilter === 'ALL' || i.categoryId === categoryFilter))
    .sort((a, b) => a.itemCode.localeCompare(b.itemCode, undefined, { numeric: true }));
  const editedCategory = category && category !== 'new' ? category : null;

  return (
    <div className="space-y-8">
      <Section title="Menu items" hint="Changes apply to new orders. Bills already taken keep their prices."
        action={mayEdit && <Button variant="primary" disabled={categories.length === 0} onClick={() => setItem('new')}>Add item</Button>}>
        <Select className="max-w-sm" aria-label="Show category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="ALL">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <DataTable
          label="Menu items" rows={items} rowKey={(i) => i.id} empty="No items yet."
          search={(i) => `${i.name} ${i.itemCode}`}
          columns={[
            { header: 'Code', cell: (i) => i.itemCode },
            { header: 'Name', cell: (i) => <>{i.name}<span className="block text-xs text-muted">{data.categories[i.categoryId]?.name} · {words(i.dietaryType)}</span></> },
            { header: 'Price', numeric: true, cell: (i) => formatMoney(i.basePricePaise, data.outlet.currency) },
            { header: 'Tax', numeric: true, cell: (i) => `${i.gstRateBps / 100}%${i.isTaxInclusive ? ' incl.' : ''}` },
            { header: 'Status', cell: (i) => (i.isAvailable ? <span className="text-ok">Available</span> : <span className="font-bold text-dirty">Sold out</span>) },
          ]}
          actions={(i) => (
            <>
              {mayToggle && (
                <Button size="sm" aria-label={`${i.isAvailable ? 'Mark sold out' : 'Mark available'} ${i.name}`}
                  onClick={() => act('setItemAvailability', { id: i.id, isAvailable: !i.isAvailable })}>
                  {i.isAvailable ? 'Sold out' : 'Available'}
                </Button>
              )}
              {mayEdit && (
                <>
                  <Button size="sm" aria-label={`Edit ${i.name}`} onClick={() => setItem(i)}>Edit</Button>
                  <Button size="sm" aria-label={`Options for ${i.name}`} onClick={() => setOptionsFor(i.id)}>Options</Button>
                  <ConfirmButton label="Remove" name={i.name} title={`Remove ${i.name}?`} confirmLabel="Remove item"
                    message="It leaves the menu. Old bills keep it." onConfirm={() => act('removeItem', { id: i.id })} />
                </>
              )}
            </>
          )}
        />
      </Section>

      {mayEdit && (
        <Section title="Categories" hint="Each category sends its kitchen tickets to one station."
          action={<Button variant="primary" onClick={() => setCategory('new')}>Add category</Button>}>
          <DataTable
            label="Categories" rows={categories} rowKey={(c) => c.id} empty="No categories yet."
            columns={[
              { header: 'Position', numeric: true, cell: (c) => c.sortOrder },
              { header: 'Name', cell: (c) => c.name },
              { header: 'Kitchen station', cell: (c) => words(c.kdsStation) },
              { header: 'Items', numeric: true, cell: (c) => Object.values(data.items).filter((i) => i.categoryId === c.id && !i.isArchived).length },
            ]}
            actions={(c) => (
              <>
                <Button size="sm" aria-label={`Edit ${c.name}`} onClick={() => setCategory(c)}>Edit</Button>
                <ConfirmButton label="Remove" name={c.name} title={`Remove ${c.name}?`} confirmLabel="Remove category"
                  message="Only an empty category can be removed." onConfirm={() => act('removeCategory', { id: c.id })} />
              </>
            )}
          />
        </Section>
      )}

      {item && <ItemDialog item={item === 'new' ? null : item} categories={categories} onClose={() => setItem(null)} />}
      {optionsFor && <OptionsDialog itemId={optionsFor} onClose={() => setOptionsFor(null)} />}
      {category && (
        <FormDialog
          title={editedCategory ? `Edit ${editedCategory.name}` : 'New category'}
          fields={[
            { name: 'name', label: 'Category name', type: 'text', maxLength: 100 },
            { name: 'kdsStation', label: 'Kitchen station', type: 'select', options: options(KDS_STATIONS) },
            { name: 'sortOrder', label: 'Position', type: 'number', hint: 'Lower numbers come first.' },
          ]}
          initial={{
            name: editedCategory?.name ?? '', kdsStation: editedCategory?.kdsStation ?? 'MAIN_KITCHEN',
            sortOrder: String(editedCategory?.sortOrder ?? categories.length + 1),
          }}
          onClose={() => setCategory(null)}
          onSubmit={(v) => act('saveCategory', {
            id: editedCategory?.id, name: String(v.name), kdsStation: v.kdsStation as KdsStation, sortOrder: toNumber(v.sortOrder!),
          }).ok}
        />
      )}
    </div>
  );
}
