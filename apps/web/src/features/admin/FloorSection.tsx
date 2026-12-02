import { TABLE_SHAPES, type FloorZone, type RestaurantTable, type TableShape } from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { act, usePos } from '@/store/posStore';
import { liveTables } from '@hospos/domain';
import { ConfirmButton, DataTable, FormDialog, saved, Section, toNumber } from './ui';

const words = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, ' ');

export function FloorSection() {
  const data = usePos((s) => s.data);
  const [table, setTable] = useState<RestaurantTable | 'new' | null>(null);
  const [zone, setZone] = useState<FloorZone | 'new' | null>(null);
  const zones = Object.values(data.zones).sort((a, b) => a.sortOrder - b.sortOrder);
  const tables = liveTables(data).sort((a, b) => a.tableNumber.localeCompare(b.tableNumber, undefined, { numeric: true }));
  const editedTable = table && table !== 'new' ? table : null;
  const editedZone = zone && zone !== 'new' ? zone : null;

  return (
    <div className="space-y-8">
      <Section title="Tables" hint="New tables go to the first clear spot. Drag them into place from the floor plan."
        action={<Button variant="primary" onClick={() => setTable('new')}>Add table</Button>}>
        <DataTable
          label="Tables" rows={tables} rowKey={(t) => t.id} empty="No tables yet." search={(t) => t.tableNumber}
          columns={[
            { header: 'Number', cell: (t) => t.tableNumber },
            { header: 'Zone', cell: (t) => data.zones[t.zoneId]?.zoneName },
            { header: 'Seats', numeric: true, cell: (t) => t.seatingCapacity },
            { header: 'Shape', cell: (t) => words(t.shape) },
            { header: 'Status', cell: (t) => words(t.status) },
          ]}
          actions={(t) => (
            <>
              <Button size="sm" aria-label={`Edit table ${t.tableNumber}`} onClick={() => setTable(t)}>Edit</Button>
              <ConfirmButton label="Remove" name={`table ${t.tableNumber}`} title={`Remove table ${t.tableNumber}?`}
                confirmLabel="Remove table" message="It leaves the floor plan. Old bills keep its number."
                onConfirm={() => act('removeTable', { id: t.id })} />
            </>
          )}
        />
      </Section>

      <Section title="Zones" hint="A price multiplier of 1.10 adds 10% to dine-in prices in that zone."
        action={<Button variant="primary" onClick={() => setZone('new')}>Add zone</Button>}>
        <DataTable
          label="Zones" rows={zones} rowKey={(z) => z.id} empty="No zones yet."
          columns={[
            { header: 'Position', numeric: true, cell: (z) => z.sortOrder },
            { header: 'Name', cell: (z) => z.zoneName },
            { header: 'Price multiplier', numeric: true, cell: (z) => `×${z.priceMultiplier.toFixed(2)}` },
            { header: 'Tables', numeric: true, cell: (z) => tables.filter((t) => t.zoneId === z.id).length },
          ]}
          actions={(z) => (
            <>
              <Button size="sm" aria-label={`Edit ${z.zoneName}`} onClick={() => setZone(z)}>Edit</Button>
              <ConfirmButton label="Remove" name={z.zoneName} title={`Remove ${z.zoneName}?`} confirmLabel="Remove zone"
                message="Only a zone without tables can be removed." onConfirm={() => act('removeZone', { id: z.id })} />
            </>
          )}
        />
      </Section>

      {table && (
        <FormDialog
          title={editedTable ? `Edit table ${editedTable.tableNumber}` : 'New table'}
          fields={[
            { name: 'tableNumber', label: 'Table number', type: 'text', maxLength: 10 },
            { name: 'seats', label: 'Seats', type: 'number' },
            { name: 'shape', label: 'Shape', type: 'select', options: TABLE_SHAPES.map((v) => ({ value: v, label: words(v) })) },
            { name: 'zoneId', label: 'Zone', type: 'select', options: zones.map((z) => ({ value: z.id, label: z.zoneName })) },
          ]}
          initial={{
            tableNumber: editedTable?.tableNumber ?? '', seats: String(editedTable?.seatingCapacity ?? 4),
            shape: editedTable?.shape ?? 'SQUARE', zoneId: editedTable?.zoneId ?? zones[0]?.id ?? '',
          }}
          onClose={() => setTable(null)}
          onSubmit={(v) => {
            const result = act('saveTable', {
              id: editedTable?.id, tableNumber: String(v.tableNumber), seatingCapacity: toNumber(v.seats!),
              shape: v.shape as TableShape, zoneId: String(v.zoneId),
            });
            if (result.ok) saved('Table saved.');
            return result.ok;
          }}
        />
      )}
      {zone && (
        <FormDialog
          title={editedZone ? `Edit ${editedZone.zoneName}` : 'New zone'}
          fields={[
            { name: 'zoneName', label: 'Zone name', type: 'text', maxLength: 80 },
            { name: 'multiplier', label: 'Price multiplier', type: 'number', hint: '1 keeps menu prices.' },
            { name: 'sortOrder', label: 'Position', type: 'number' },
          ]}
          initial={{
            zoneName: editedZone?.zoneName ?? '', multiplier: String(editedZone?.priceMultiplier ?? 1),
            sortOrder: String(editedZone?.sortOrder ?? zones.length + 1),
          }}
          onClose={() => setZone(null)}
          onSubmit={(v) => act('saveZone', {
            id: editedZone?.id, zoneName: String(v.zoneName), priceMultiplier: toNumber(v.multiplier!), sortOrder: toNumber(v.sortOrder!),
          }).ok}
        />
      )}
    </div>
  );
}
