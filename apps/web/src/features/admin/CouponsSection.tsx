import { formatMoney, type Discount } from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Coupon } from '@hospos/domain';
import { act, usePos } from '@/store/posStore';
import { ConfirmButton, DataTable, FormDialog, fromHundredths, saved, Section, toHundredths } from './ui';

export function CouponsSection() {
  const coupons = usePos((s) => s.data.coupons);
  const currency = usePos((s) => s.data.outlet.currency);
  const [editing, setEditing] = useState<Coupon | 'new' | null>(null);
  const current = editing && editing !== 'new' ? editing : null;
  const off = (d: Discount) => (d.type === 'PERCENT' ? `${d.value / 100}%` : formatMoney(d.value, currency));

  return (
    <Section title="Coupons" action={<Button variant="primary" onClick={() => setEditing('new')}>Add coupon</Button>}>
      <DataTable
        label="Coupons" rows={coupons} rowKey={(c) => c.code} empty="No coupons yet."
        columns={[
          { header: 'Code', cell: (c) => c.code },
          { header: 'Discount', numeric: true, cell: (c) => off(c.discount) },
          { header: 'Minimum bill', numeric: true, cell: (c) => formatMoney(c.minSubtotalPaise, currency) },
        ]}
        actions={(c) => (
          <>
            <Button size="sm" aria-label={`Edit ${c.code}`} onClick={() => setEditing(c)}>Edit</Button>
            <ConfirmButton label="Remove" name={c.code} title={`Remove ${c.code}?`} confirmLabel="Remove coupon"
              message="It can no longer be applied. Discounts already given stay." onConfirm={() => act('removeCoupon', { code: c.code })} />
          </>
        )}
      />
      {editing && (
        <FormDialog
          title={current ? `Edit ${current.code}` : 'New coupon'}
          fields={[
            { name: 'code', label: 'Coupon code', type: 'text', maxLength: 20 },
            { name: 'type', label: 'Type', type: 'select', options: [{ value: 'PERCENT', label: 'Percent off' }, { value: 'FLAT', label: 'Amount off' }] },
            { name: 'value', label: 'Value', type: 'money' },
            { name: 'minimum', label: 'Minimum bill', type: 'money' },
          ]}
          initial={{
            code: current?.code ?? '', type: current?.discount.type ?? 'PERCENT',
            value: current ? fromHundredths(current.discount.value) : '', minimum: fromHundredths(current?.minSubtotalPaise ?? 0),
          }}
          onClose={() => setEditing(null)}
          onSubmit={(v) => {
            const result = act('saveCoupon', {
              originalCode: current?.code, code: String(v.code),
              discount: { type: v.type as Discount['type'], value: toHundredths(v.value!) },
              minSubtotalPaise: toHundredths(v.minimum!),
            });
            if (result.ok) saved('Coupon saved.');
            return result.ok;
          }}
        />
      )}
    </Section>
  );
}
