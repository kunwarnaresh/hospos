import { formatMoney, type Customer } from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { act, usePos } from '@/store/posStore';
import { ConfirmButton, DataTable, FormDialog, saved, Section } from './ui';

export function CustomersSection() {
  const data = usePos((s) => s.data);
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const current = editing && editing !== 'new' ? editing : null;
  const customers = Object.values(data.customers).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Section title="Customers" action={<Button variant="primary" onClick={() => setEditing('new')}>Add customer</Button>}>
      <DataTable
        label="Customers" rows={customers} rowKey={(c) => c.id} empty="No customers yet." search={(c) => `${c.name} ${c.phone}`}
        columns={[
          { header: 'Name', cell: (c) => <>{c.name}{c.email && <span className="block text-xs text-muted">{c.email}</span>}{c.gstin && <span className="block text-xs text-muted">GSTIN {c.gstin}</span>}</> },
          { header: 'Phone', cell: (c) => c.phone },
          { header: 'Visits', numeric: true, cell: (c) => c.totalVisits },
          { header: 'Points', numeric: true, cell: (c) => c.loyaltyPoints },
          { header: 'Spent', numeric: true, cell: (c) => formatMoney(c.lifetimeSpendPaise, data.outlet.currency) },
        ]}
        actions={(c) => (
          <>
            <Button size="sm" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}>Edit</Button>
            <ConfirmButton label="Remove" name={c.name} title={`Remove ${c.name}?`} confirmLabel="Remove customer"
              message="Customers with orders or bookings are kept." onConfirm={() => act('removeCustomer', { id: c.id })} />
          </>
        )}
      />
      {editing && (
        <FormDialog
          title={current ? `Edit ${current.name}` : 'New customer'}
          fields={[
            { name: 'name', label: 'Name', type: 'text', maxLength: 160 },
            { name: 'phone', label: 'Phone', type: 'text', maxLength: 20 },
            { name: 'email', label: 'Email', type: 'text', maxLength: 254 },
            { name: 'dietary', label: 'Food preference', type: 'text', maxLength: 255 },
            { name: 'gstin', label: 'GSTIN (business customers)', type: 'text', maxLength: 15, hint: 'Their bills become B2B tax invoices.' },
            { name: 'address', label: 'Billing address', type: 'text', maxLength: 200, hint: 'Needed with a GSTIN.' },
          ]}
          initial={{
            name: current?.name ?? '', phone: current?.phone ?? '', email: current?.email ?? '',
            dietary: current?.dietaryPreferences ?? '', gstin: current?.gstin ?? '', address: current?.address ?? '',
          }}
          onClose={() => setEditing(null)}
          onSubmit={(v) => {
            const result = act('saveCustomer', {
              id: current?.id, name: String(v.name), phone: String(v.phone), email: String(v.email),
              dietaryPreferences: String(v.dietary), gstin: String(v.gstin), address: String(v.address),
            });
            if (result.ok) saved('Customer saved.');
            return result.ok;
          }}
        />
      )}
    </Section>
  );
}
