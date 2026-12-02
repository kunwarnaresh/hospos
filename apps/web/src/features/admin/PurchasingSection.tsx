// Suppliers, purchase orders and goods receiving.
import {
  OPEN_PO_STATUSES, purchaseOrderTotal, reorderSuggestions, stockValuePaise, type PosData,
} from '@hospos/domain';
import { formatMoney, type Id, type PurchaseOrder, type PurchaseOrderStatus, type Supplier } from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/dialog';
import { Input, Select } from '@/components/ui/input';
import { formatDay } from '@/lib/utils';
import { act, usePos } from '@/store/posStore';
import { DataTable, FormDialog, fromHundredths, saved, Section, toHundredths, toNumber } from './ui';

const STATUS: Record<PurchaseOrderStatus, { label: string; className: string }> = {
  DRAFT: { label: 'Draft', className: 'text-muted' },
  ORDERED: { label: 'Ordered', className: 'text-bill' },
  PARTLY_RECEIVED: { label: 'Partly received', className: 'text-busy' },
  RECEIVED: { label: 'Received', className: 'text-ok' },
  CLOSED: { label: 'Closed short', className: 'text-muted' },
  CANCELLED: { label: 'Cancelled', className: 'text-muted line-through' },
};

const unitOf = (d: PosData, inventoryItemId: Id) => d.inventory[inventoryItemId]?.unitOfMeasure.toLowerCase() ?? '';
const nameOf = (d: PosData, inventoryItemId: Id) => d.inventory[inventoryItemId]?.name ?? 'Removed item';

type Dialog =
  | { kind: 'order'; po?: PurchaseOrder; preset?: Draft }
  | { kind: 'receive'; po: PurchaseOrder }
  | { kind: 'view'; po: PurchaseOrder }
  | { kind: 'close'; po: PurchaseOrder }
  | { kind: 'direct' }
  | { kind: 'supplier'; supplier?: Supplier };

export function PurchasingSection() {
  const d = usePos((s) => s.data);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const suppliers = Object.values(d.suppliers).sort((a, b) => a.name.localeCompare(b.name));
  const activeSuppliers = suppliers.filter((s) => s.isActive);
  const orders = Object.values(d.purchaseOrders)
    .filter((po) => showClosed || OPEN_PO_STATUSES.has(po.status))
    .sort((a, b) => b.poNumber.localeCompare(a.poNumber));
  const suggestions = reorderSuggestions(d);
  const openCount = Object.values(d.purchaseOrders).filter((po) => OPEN_PO_STATUSES.has(po.status)).length;
  const money = (paise: number) => formatMoney(paise, d.outlet.currency);
  const noStock = Object.keys(d.inventory).length === 0;

  const draftFromSuggestions = (): Draft => {
    // The supplier most of the low items last came from.
    const counts = new Map<Id, number>();
    for (const s of suggestions) if (s.supplierId && d.suppliers[s.supplierId]?.isActive) counts.set(s.supplierId, (counts.get(s.supplierId) ?? 0) + 1);
    const supplierId = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? activeSuppliers[0]?.id ?? '';
    return {
      supplierId, expectedDate: '', notes: '',
      lines: suggestions.map((s) => ({ inventoryItemId: s.item.id, quantity: String(s.suggested), cost: fromHundredths(s.unitCostPaise) })),
    };
  };

  return (
    <div className="space-y-8">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[
          ['Stock value', money(stockValuePaise(d))],
          ['Open purchase orders', String(openCount)],
          ['Items to reorder', String(suggestions.length)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-3">
            <dt className="text-xs uppercase text-muted">{label}</dt>
            <dd className="text-xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      {suggestions.length > 0 && (
        <Section title="Reorder" hint="At or below the reorder level. The suggestion tops up to twice that level, less what is already on order."
          action={<Button variant="primary" disabled={activeSuppliers.length === 0}
            onClick={() => setDialog({ kind: 'order', preset: draftFromSuggestions() })}>Draft purchase order</Button>}>
          <DataTable
            label="Items to reorder" rows={suggestions} rowKey={(s) => s.item.id} empty=""
            columns={[
              { header: 'Item', cell: (s) => s.item.name },
              { header: 'In stock', numeric: true, cell: (s) => `${s.item.currentStock} ${s.item.unitOfMeasure.toLowerCase()}` },
              { header: 'Reorder at', numeric: true, cell: (s) => s.item.reorderLevel },
              { header: 'On order', numeric: true, cell: (s) => s.onOrder },
              { header: 'Suggested', numeric: true, cell: (s) => <span className="font-bold">{s.suggested}</span> },
              { header: 'Last supplier', cell: (s) => (s.supplierId && d.suppliers[s.supplierId]?.name) || '—' },
            ]}
          />
          {activeSuppliers.length === 0 && <p className="text-sm text-muted">Add a supplier below to draft an order.</p>}
        </Section>
      )}

      <Section title="Purchase orders" hint="Draft, send to the supplier, then receive what arrives. Receiving adds to stock and updates the average cost."
        action={
          <div className="flex flex-wrap gap-2">
            <Button disabled={noStock} onClick={() => setDialog({ kind: 'direct' })}>Receive without order</Button>
            <Button variant="primary" disabled={activeSuppliers.length === 0 || noStock} onClick={() => setDialog({ kind: 'order' })}>New purchase order</Button>
          </div>
        }>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" className="size-4" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show received and cancelled orders
        </label>
        <DataTable
          label="Purchase orders" rows={orders} rowKey={(po) => po.id}
          empty={activeSuppliers.length === 0 ? 'Add a supplier first.' : 'No open purchase orders.'}
          search={(po) => `${po.poNumber} ${d.suppliers[po.supplierId]?.name ?? ''}`}
          columns={[
            { header: 'Number', cell: (po) => <span className="font-semibold">{po.poNumber}</span> },
            { header: 'Supplier', cell: (po) => d.suppliers[po.supplierId]?.name ?? '—' },
            { header: 'Status', cell: (po) => <span className={`font-semibold ${STATUS[po.status].className}`}>{STATUS[po.status].label}</span> },
            { header: 'Items', numeric: true, cell: (po) => po.lines.length },
            { header: 'Value', numeric: true, cell: (po) => money(purchaseOrderTotal(po)) },
            { header: 'Expected', cell: (po) => (po.expectedDate ? formatDay(`${po.expectedDate}T00:00:00`) : '—') },
          ]}
          actions={(po) => (
            <>
              {po.status === 'DRAFT' && <Button size="sm" aria-label={`Edit ${po.poNumber}`} onClick={() => setDialog({ kind: 'order', po })}>Edit</Button>}
              {po.status === 'DRAFT' && (
                <Button size="sm" variant="info" aria-label={`Place ${po.poNumber}`}
                  onClick={() => { if (act('placePurchaseOrder', { id: po.id }).ok) saved(`${po.poNumber} marked as ordered.`); }}>Place order</Button>
              )}
              {OPEN_PO_STATUSES.has(po.status) && (
                <Button size="sm" variant="success" aria-label={`Receive ${po.poNumber}`} onClick={() => setDialog({ kind: 'receive', po })}>Receive</Button>
              )}
              <Button size="sm" variant="ghost" aria-label={`View ${po.poNumber}`} onClick={() => setDialog({ kind: 'view', po })}>View</Button>
              {OPEN_PO_STATUSES.has(po.status) && (
                <Button size="sm" variant="ghost" aria-label={`Close ${po.poNumber}`} onClick={() => setDialog({ kind: 'close', po })}>
                  {po.status === 'PARTLY_RECEIVED' ? 'Close' : 'Cancel'}
                </Button>
              )}
            </>
          )}
        />
      </Section>

      <Section title="Suppliers" action={<Button variant="primary" onClick={() => setDialog({ kind: 'supplier' })}>Add supplier</Button>}>
        <DataTable
          label="Suppliers" rows={suppliers} rowKey={(s) => s.id} empty="No suppliers yet." search={(s) => `${s.name} ${s.contactName} ${s.phone}`}
          columns={[
            { header: 'Name', cell: (s) => <span className={s.isActive ? 'font-semibold' : 'text-muted line-through'}>{s.name}</span> },
            { header: 'Contact', cell: (s) => [s.contactName, s.phone].filter(Boolean).join(', ') || '—' },
            { header: 'GSTIN', cell: (s) => s.gstin || '—' },
            { header: 'Delivery', numeric: true, cell: (s) => `${s.leadTimeDays} ${s.leadTimeDays === 1 ? 'day' : 'days'}` },
          ]}
          actions={(s) => (
            <>
              <Button size="sm" aria-label={`Edit ${s.name}`} onClick={() => setDialog({ kind: 'supplier', supplier: s })}>Edit</Button>
              <Button size="sm" variant="ghost" aria-label={`${s.isActive ? 'Stop using' : 'Use'} ${s.name}`}
                onClick={() => act('setSupplierActive', { id: s.id, isActive: !s.isActive })}>{s.isActive ? 'Stop using' : 'Use again'}</Button>
            </>
          )}
        />
      </Section>

      {dialog?.kind === 'order' && <OrderDialog po={dialog.po} preset={dialog.preset} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'receive' && <ReceiveDialog po={dialog.po} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'view' && <ViewDialog po={dialog.po} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'direct' && <DirectReceiveDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'close' && (
        <FormDialog
          title={`${dialog.po.status === 'PARTLY_RECEIVED' ? 'Close' : 'Cancel'} ${dialog.po.poNumber}?`}
          fields={[{ name: 'reason', label: 'Reason', type: 'text', maxLength: 300,
            hint: dialog.po.status === 'PARTLY_RECEIVED' ? 'What was received stays in stock; the rest is no longer expected.' : undefined }]}
          initial={{ reason: '' }}
          submitLabel={dialog.po.status === 'PARTLY_RECEIVED' ? 'Close order' : 'Cancel order'}
          onClose={() => setDialog(null)}
          onSubmit={(v) => act('closePurchaseOrder', { id: dialog.po.id, reason: String(v.reason) }).ok}
        />
      )}
      {dialog?.kind === 'supplier' && <SupplierDialog supplier={dialog.supplier} onClose={() => setDialog(null)} />}
    </div>
  );
}

function SupplierDialog({ supplier, onClose }: { supplier?: Supplier; onClose: () => void }) {
  return (
    <FormDialog
      title={supplier ? `Edit ${supplier.name}` : 'New supplier'}
      fields={[
        { name: 'name', label: 'Supplier name', type: 'text', maxLength: 160 },
        { name: 'contactName', label: 'Contact person', type: 'text', maxLength: 160 },
        { name: 'phone', label: 'Phone', type: 'text', maxLength: 20 },
        { name: 'email', label: 'Email', type: 'text', maxLength: 254 },
        { name: 'gstin', label: 'GSTIN', type: 'text', maxLength: 15 },
        { name: 'address', label: 'Address', type: 'text', maxLength: 300 },
        { name: 'leadTimeDays', label: 'Delivery time (days)', type: 'number' },
      ]}
      initial={{
        name: supplier?.name ?? '', contactName: supplier?.contactName ?? '', phone: supplier?.phone ?? '',
        email: supplier?.email ?? '', gstin: supplier?.gstin ?? '', address: supplier?.address ?? '',
        leadTimeDays: String(supplier?.leadTimeDays ?? 1),
      }}
      onClose={onClose}
      onSubmit={(v) => {
        const result = act('saveSupplier', {
          id: supplier?.id, name: String(v.name), contactName: String(v.contactName), phone: String(v.phone),
          email: String(v.email), gstin: String(v.gstin), address: String(v.address), leadTimeDays: toNumber(v.leadTimeDays!),
        });
        if (result.ok) saved('Supplier saved.');
        return result.ok;
      }}
    />
  );
}

// ── Order lines typed by the person ──────────────────────────────────────

interface LineInput { inventoryItemId: Id; quantity: string; cost: string }
interface Draft { supplierId: Id; expectedDate: string; notes: string; lines: LineInput[] }

const toLines = (lines: LineInput[]) => lines.map((l) => ({
  inventoryItemId: l.inventoryItemId, quantity: toNumber(l.quantity), unitCostPaise: toHundredths(l.cost),
}));

function LinesEditor({ lines, onChange }: { lines: LineInput[]; onChange: (lines: LineInput[]) => void }) {
  const d = usePos((s) => s.data);
  const items = Object.values(d.inventory).sort((a, b) => a.name.localeCompare(b.name));
  const set = (index: number, patch: Partial<LineInput>) => onChange(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));
  const unused = items.find((i) => !lines.some((l) => l.inventoryItemId === i.id));
  const total = lines.reduce((sum, l) => {
    const q = toNumber(l.quantity);
    const c = toHundredths(l.cost);
    return Number.isFinite(q) && Number.isFinite(c) ? sum + Math.round(q * c) : sum;
  }, 0);
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm text-muted">Items</legend>
      {lines.map((line, index) => (
        <div key={index} className="grid grid-cols-[1fr_5rem_6rem_auto] items-end gap-1.5">
          <Select aria-label={`Item ${index + 1}`} value={line.inventoryItemId} onChange={(e) => {
            const item = d.inventory[e.target.value];
            set(index, { inventoryItemId: e.target.value, cost: item ? fromHundredths(item.avgCostPerUnitPaise) : line.cost });
          }}>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unitOfMeasure.toLowerCase()})</option>)}
          </Select>
          <label className="text-xs text-muted">Qty
            <Input aria-label={`Quantity of item ${index + 1}`} inputMode="decimal" value={line.quantity} onChange={(e) => set(index, { quantity: e.target.value })} />
          </label>
          <label className="text-xs text-muted">Cost / unit
            <Input aria-label={`Cost of item ${index + 1}`} inputMode="decimal" value={line.cost} onChange={(e) => set(index, { cost: e.target.value })} />
          </label>
          <Button size="icon" variant="ghost" aria-label={`Remove item ${index + 1}`} disabled={lines.length === 1}
            onClick={() => onChange(lines.filter((_, i) => i !== index))}>×</Button>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" disabled={!unused} onClick={() => unused && onChange([...lines, {
          inventoryItemId: unused.id, quantity: '', cost: fromHundredths(unused.avgCostPerUnitPaise),
        }])}>Add item</Button>
        <span className="text-sm">Total <span className="font-bold tabular-nums">{formatMoney(total, d.outlet.currency)}</span></span>
      </div>
    </fieldset>
  );
}

function firstLine(d: PosData): LineInput[] {
  const first = Object.values(d.inventory).sort((a, b) => a.name.localeCompare(b.name))[0];
  return first ? [{ inventoryItemId: first.id, quantity: '', cost: fromHundredths(first.avgCostPerUnitPaise) }] : [];
}

function OrderDialog({ po, preset, onClose }: { po?: PurchaseOrder; preset?: Draft; onClose: () => void }) {
  const d = usePos((s) => s.data);
  const suppliers = Object.values(d.suppliers).filter((s) => s.isActive).sort((a, b) => a.name.localeCompare(b.name));
  const [draft, setDraft] = useState<Draft>(() => preset ?? (po
    ? {
      supplierId: po.supplierId, expectedDate: po.expectedDate ?? '', notes: po.notes,
      lines: po.lines.map((l) => ({ inventoryItemId: l.inventoryItemId, quantity: String(l.quantityOrdered), cost: fromHundredths(l.unitCostPaise) })),
    }
    : { supplierId: suppliers[0]?.id ?? '', expectedDate: '', notes: '', lines: firstLine(d) }));

  const save = (place: boolean) => {
    const result = act('savePurchaseOrder', {
      id: po?.id, supplierId: draft.supplierId, expectedDate: draft.expectedDate || null, notes: draft.notes, lines: toLines(draft.lines),
    });
    if (!result.ok) return;
    if (place && !act('placePurchaseOrder', { id: result.value }).ok) return;
    saved(place ? 'Purchase order placed.' : 'Purchase order saved as a draft.');
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={po ? `Edit ${po.poNumber}` : 'New purchase order'} className="w-[min(96vw,40rem)]">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(false); }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-muted">Supplier
            <Select aria-label="Supplier" value={draft.supplierId} onChange={(e) => setDraft({ ...draft, supplierId: e.target.value })}>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </label>
          <label className="block text-sm text-muted">Expected delivery
            <Input aria-label="Expected delivery" type="date" value={draft.expectedDate} onChange={(e) => setDraft({ ...draft, expectedDate: e.target.value })} />
          </label>
        </div>
        <LinesEditor lines={draft.lines} onChange={(lines) => setDraft({ ...draft, lines })} />
        <label className="block text-sm text-muted">Notes for the supplier
          <Input aria-label="Notes" maxLength={500} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
        </label>
        <div className="grid grid-cols-3 gap-2">
          <Button size="lg" onClick={onClose}>Cancel</Button>
          <Button size="lg" type="submit">Save draft</Button>
          <Button size="lg" variant="primary" onClick={() => save(true)}>Place order</Button>
        </div>
      </form>
    </Modal>
  );
}

function ReceiveDialog({ po, onClose }: { po: PurchaseOrder; onClose: () => void }) {
  const d = usePos((s) => s.data);
  const [invoiceRef, setInvoiceRef] = useState('');
  const [rows, setRows] = useState(() => po.lines.map((l) => ({
    lineId: l.id, quantity: String(Math.max(Math.round((l.quantityOrdered - l.quantityReceived) * 1000) / 1000, 0)),
    cost: fromHundredths(l.unitCostPaise),
  })));
  const set = (index: number, patch: Partial<(typeof rows)[number]>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  return (
    <Modal open onClose={onClose} title={`Receive ${po.poNumber}`} description={d.suppliers[po.supplierId]?.name} className="w-[min(96vw,40rem)]">
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        const result = act('receivePurchaseOrder', {
          id: po.id, invoiceRef,
          lines: rows.map((r) => ({ lineId: r.lineId, quantity: r.quantity.trim() === '' ? 0 : toNumber(r.quantity), unitCostPaise: toHundredths(r.cost) })),
        });
        if (result.ok) { saved('Goods received. Stock updated.'); onClose(); }
      }}>
        <label className="block text-sm text-muted">Supplier bill or challan number
          <Input aria-label="Bill number" maxLength={64} value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} />
        </label>
        <p className="text-xs text-muted">Enter what actually arrived. Leave 0 for items that did not come; they stay on order.</p>
        {po.lines.map((line, index) => (
          <div key={line.id} className="grid grid-cols-[1fr_5rem_6rem] items-end gap-1.5">
            <div className="text-sm">
              <div className="font-semibold">{nameOf(d, line.inventoryItemId)}</div>
              <div className="text-xs text-muted">Ordered {line.quantityOrdered} {unitOf(d, line.inventoryItemId)}, received {line.quantityReceived}</div>
            </div>
            <label className="text-xs text-muted">Received
              <Input aria-label={`Received ${nameOf(d, line.inventoryItemId)}`} inputMode="decimal" value={rows[index]!.quantity}
                onChange={(e) => set(index, { quantity: e.target.value })} />
            </label>
            <label className="text-xs text-muted">Cost / unit
              <Input aria-label={`Cost of ${nameOf(d, line.inventoryItemId)}`} inputMode="decimal" value={rows[index]!.cost}
                onChange={(e) => set(index, { cost: e.target.value })} />
            </label>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" onClick={onClose}>Cancel</Button>
          <Button size="lg" type="submit" variant="primary">Receive goods</Button>
        </div>
      </form>
    </Modal>
  );
}

function DirectReceiveDialog({ onClose }: { onClose: () => void }) {
  const d = usePos((s) => s.data);
  const suppliers = Object.values(d.suppliers).filter((s) => s.isActive).sort((a, b) => a.name.localeCompare(b.name));
  const [supplierId, setSupplierId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [lines, setLines] = useState<LineInput[]>(() => firstLine(d));
  return (
    <Modal open onClose={onClose} title="Receive without order" description="For goods bought without a purchase order, such as at the market."
      className="w-[min(96vw,40rem)]">
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        const result = act('receiveStock', { supplierId: supplierId || null, invoiceRef, lines: toLines(lines) });
        if (result.ok) { saved('Goods received. Stock updated.'); onClose(); }
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-muted">Supplier
            <Select aria-label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Not a regular supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </label>
          <label className="block text-sm text-muted">Bill number
            <Input aria-label="Bill number" maxLength={64} value={invoiceRef} onChange={(e) => setInvoiceRef(e.target.value)} />
          </label>
        </div>
        <LinesEditor lines={lines} onChange={setLines} />
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" onClick={onClose}>Cancel</Button>
          <Button size="lg" type="submit" variant="primary">Receive goods</Button>
        </div>
      </form>
    </Modal>
  );
}

function ViewDialog({ po, onClose }: { po: PurchaseOrder; onClose: () => void }) {
  const d = usePos((s) => s.data);
  const supplier = d.suppliers[po.supplierId];
  const money = (paise: number) => formatMoney(paise, d.outlet.currency);
  return (
    <Modal open onClose={onClose} title={po.poNumber} description={`${supplier?.name ?? ''} · ${STATUS[po.status].label}`} className="w-[min(96vw,40rem)]">
      <div className="space-y-3 text-sm">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
          <dt className="text-muted">Created</dt><dd>{formatDay(po.createdAt)}</dd>
          {po.orderedAt && <><dt className="text-muted">Ordered</dt><dd>{formatDay(po.orderedAt)}</dd></>}
          {po.expectedDate && <><dt className="text-muted">Expected</dt><dd>{formatDay(`${po.expectedDate}T00:00:00`)}</dd></>}
          {supplier?.phone && <><dt className="text-muted">Supplier phone</dt><dd>{supplier.phone}</dd></>}
          {po.closeReason && <><dt className="text-muted">Reason closed</dt><dd>{po.closeReason}</dd></>}
        </dl>
        {po.notes && <p className="rounded-lg bg-surface-2 p-2">{po.notes}</p>}
        <DataTable
          label={`Items on ${po.poNumber}`} rows={po.lines} rowKey={(l) => l.id} empty=""
          columns={[
            { header: 'Item', cell: (l) => nameOf(d, l.inventoryItemId) },
            { header: 'Ordered', numeric: true, cell: (l) => `${l.quantityOrdered} ${unitOf(d, l.inventoryItemId)}` },
            { header: 'Received', numeric: true, cell: (l) => l.quantityReceived },
            { header: 'Cost / unit', numeric: true, cell: (l) => money(l.unitCostPaise) },
            { header: 'Amount', numeric: true, cell: (l) => money(Math.round(l.quantityOrdered * l.unitCostPaise)) },
          ]}
        />
        <p className="text-right">Total <span className="font-bold tabular-nums">{money(purchaseOrderTotal(po))}</span></p>
        <div className="grid grid-cols-2 gap-2">
          <Button size="lg" onClick={() => window.print()}>Print</Button>
          <Button size="lg" variant="primary" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}
