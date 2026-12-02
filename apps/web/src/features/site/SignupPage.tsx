import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { FieldInput, type Field, type Values } from '@/features/admin/ui';
import { api, ApiFailure, type AccountDetails } from '@/lib/api';
import { deviceKey, rememberAccount } from '@/lib/account';
import { SiteLayout } from './SiteLayout';

const GROUPS: Array<{ title: string; fields: Field[] }> = [
  {
    title: 'Your account',
    fields: [
      { name: 'ownerName', label: 'Your name', type: 'text', maxLength: 160 },
      { name: 'email', label: 'Email', type: 'text', maxLength: 254 },
      { name: 'password', label: 'Password', type: 'password', maxLength: 200, hint: 'At least 10 characters.' },
      { name: 'pin', label: 'Till PIN', type: 'password', maxLength: 6, hint: '4 to 6 digits. You use it to sign in at the till.' },
    ],
  },
  {
    title: 'Your restaurant',
    fields: [
      { name: 'businessName', label: 'Restaurant name', type: 'text', maxLength: 160 },
      { name: 'phone', label: 'Phone', type: 'text', maxLength: 20 },
      { name: 'addressLine1', label: 'Address', type: 'text', maxLength: 200 },
      { name: 'city', label: 'City', type: 'text', maxLength: 80 },
      { name: 'state', label: 'State', type: 'text', maxLength: 80 },
      { name: 'pincode', label: 'PIN code', type: 'number', maxLength: 6 },
      { name: 'gstin', label: 'GSTIN (optional)', type: 'text', maxLength: 15, hint: 'Leave empty to bill without tax.' },
      { name: 'sampleMenu', label: 'Start with a sample menu and tables', type: 'checkbox', hint: 'You can edit or remove them.' },
    ],
  },
];

const EMPTY: Values = {
  ownerName: '', email: '', password: '', pin: '', businessName: '', phone: '', addressLine1: '', city: '', state: '',
  pincode: '', gstin: '', sampleMenu: true,
};

export function SignupPage() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setProblem('');
    try {
      const details = await api<AccountDetails>('/api/auth/signup', { ...values, deviceKey: deviceKey() });
      rememberAccount({ tenantId: details.tenantId, businessId: details.business.businessId, businessName: details.business.name });
      // A full load, so the app starts in account mode.
      window.location.assign('/account?welcome=1');
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };

  return (
    <SiteLayout>
      <main className="mx-auto max-w-xl px-4 py-8">
        <h1 className="mb-1 text-2xl font-bold">Create your account</h1>
        <p className="mb-6 text-sm text-muted">Free for 14 days. Already have an account? <Link to="/login" className="underline">Log in</Link></p>
        <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
          {GROUPS.map((group) => (
            <fieldset key={group.title} className="space-y-3">
              <legend className="mb-2 text-lg font-bold">{group.title}</legend>
              {group.fields.map((field) => (
                <FieldInput key={field.name} field={field} value={values[field.name] ?? ''}
                  onChange={(v) => setValues((current) => ({ ...current, [field.name]: v }))} />
              ))}
            </fieldset>
          ))}
          {problem && <p role="alert" className="rounded-lg border border-dirty bg-dirty/10 p-3 text-sm">{problem}</p>}
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
            {busy ? 'Creating your account…' : 'Create account'}
          </Button>
        </form>
      </main>
    </SiteLayout>
  );
}
