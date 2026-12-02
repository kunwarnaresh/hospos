import { TAX_SCHEMES, type TaxScheme } from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { can } from '@hospos/domain';
import { account, act, usePos } from '@/store/posStore';
import { Select } from '@/components/ui/input';
import { useUi, type PaperWidth } from '@/store/uiStore';
import { FieldInput, fromHundredths, saved, Section, toHundredths, type Field, type Values } from './ui';

const TAX_LABELS: Record<TaxScheme, string> = {
  REGULAR_GST: 'GST (regular)',
  COMPOSITION_GST: 'GST composition scheme',
  VAT: 'VAT',
  NONE: 'No tax',
};

const FIELDS: Field[] = [
  { name: 'outletName', label: 'Restaurant name', type: 'text', maxLength: 160 },
  { name: 'outletCode', label: 'Outlet code', type: 'text', maxLength: 20 },
  { name: 'addressLine1', label: 'Address', type: 'text', maxLength: 200 },
  { name: 'city', label: 'City', type: 'text', maxLength: 80 },
  { name: 'state', label: 'State', type: 'text', maxLength: 80 },
  { name: 'pincode', label: 'PIN code', type: 'number', maxLength: 6 },
  { name: 'phone', label: 'Phone', type: 'text', maxLength: 20 },
  { name: 'taxScheme', label: 'Tax type', type: 'select', options: TAX_SCHEMES.map((v) => ({ value: v, label: TAX_LABELS[v] })) },
  { name: 'gstin', label: 'GSTIN', type: 'text', maxLength: 15 },
  { name: 'fssaiNumber', label: 'FSSAI licence number', type: 'number', maxLength: 14 },
  { name: 'upiVpa', label: 'UPI ID for QR payments', type: 'text', maxLength: 120 },
  { name: 'serviceCharge', label: 'Service charge (%)', type: 'money', hint: 'Applies to new dine-in orders. 0 means none.' },
  { name: 'deviceCode', label: 'Invoice series', type: 'text', maxLength: 4, hint: 'Starts every invoice number from this terminal.' },
  { name: 'isDemo', label: 'Sample data mode', type: 'checkbox', hint: 'Bills are marked as not valid invoices. Keep this on until the app is ready for real billing.' },
];

export function RestaurantSection() {
  const data = usePos((s) => s.data);
  const [values, setValues] = useState<Values>(() => ({
    ...data.outlet,
    id: '', tenantId: '', currency: '', timezone: '',
    serviceCharge: fromHundredths(data.outlet.serviceChargeBps),
    deviceCode: data.deviceCode,
  }) as unknown as Values);
  const mayEdit = can(data, 'admin.restaurant');
  const paperWidth = useUi((s) => s.paperWidth);
  const setPaperWidth = useUi((s) => s.setPaperWidth);
  const text = (key: string) => String(values[key] ?? '');

  return (
    <div className="max-w-3xl space-y-8">
      <Section title="Restaurant details" hint="Printed on every bill.">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const result = act('updateOutlet', {
              outletName: text('outletName'), outletCode: text('outletCode'), addressLine1: text('addressLine1'),
              city: text('city'), state: text('state'), pincode: text('pincode'), phone: text('phone'),
              taxScheme: text('taxScheme') as TaxScheme, gstin: text('gstin'), fssaiNumber: text('fssaiNumber'),
              upiVpa: text('upiVpa'), serviceChargeBps: toHundredths(values.serviceCharge ?? ''),
              deviceCode: text('deviceCode'), isDemo: values.isDemo === true,
            });
            if (result.ok) saved('Restaurant details saved.');
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {/* For a business account the server assigns invoice series, and bills are real. */}
            {FIELDS.filter((field) => !(account && (field.name === 'isDemo' || field.name === 'deviceCode'))).map((field) => (
              <div key={field.name} className={field.type === 'checkbox' || field.name === 'addressLine1' ? 'sm:col-span-2' : undefined}>
                <FieldInput field={field} value={values[field.name] ?? ''}
                  onChange={(v) => setValues((current) => ({ ...current, [field.name]: v }))} />
              </div>
            ))}
          </div>
          <Button type="submit" variant="primary" size="lg" disabled={!mayEdit}>Save details</Button>
        </form>
      </Section>

      <Section title="Receipt printer" hint="Saved on this device only.">
        <label className="block text-sm text-muted">
          Paper width
          <Select aria-label="Paper width" value={paperWidth} onChange={(e) => setPaperWidth(Number(e.target.value) as PaperWidth)}>
            <option value={80}>80 mm (3 inch)</option>
            <option value={58}>58 mm (2 inch)</option>
          </Select>
        </label>
      </Section>

      <Section title="Sign-in">
        <FieldInput
          field={{ name: 'requireSignIn', label: 'Ask for a PIN when the app opens', type: 'checkbox', hint: 'Also adds a Lock button to the top bar. Change the sample PINs first.' }}
          value={data.settings.requireSignIn}
          onChange={(v) => {
            // The person turning this on stays signed in.
            if (v === true) useUi.getState().setUnlocked(true);
            if (act('setRequireSignIn', { required: v === true }).ok) saved();
          }}
        />
      </Section>
    </div>
  );
}
