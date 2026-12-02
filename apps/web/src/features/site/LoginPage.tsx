import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { FieldInput } from '@/features/admin/ui';
import { api, ApiFailure, type AccountDetails } from '@/lib/api';
import { deviceKey, lastBusinessId, rememberAccount } from '@/lib/account';
import { SiteLayout } from './SiteLayout';

export function LoginPage() {
  const [businessId, setBusinessId] = useState(lastBusinessId);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setProblem('');
    try {
      const details = await api<AccountDetails>('/api/auth/login', { businessId, email, password, deviceKey: deviceKey() });
      rememberAccount({ tenantId: details.tenantId, businessId: details.business.businessId, businessName: details.business.name });
      window.location.assign('/pos/tables');
    } catch (error) {
      setProblem(error instanceof ApiFailure ? error.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  };

  return (
    <SiteLayout>
      <main className="mx-auto max-w-sm px-4 py-10">
        <h1 className="mb-1 text-2xl font-bold">Log in</h1>
        <p className="mb-6 text-sm text-muted">New here? <Link to="/signup" className="underline">Create an account</Link></p>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
          <FieldInput field={{ name: 'businessId', label: 'Business ID', type: 'text', maxLength: 63, hint: 'Shown on your Account page, for example spice-route.' }}
            value={businessId} onChange={(v) => setBusinessId(String(v))} />
          <FieldInput field={{ name: 'email', label: 'Email', type: 'text', maxLength: 254 }} value={email} onChange={(v) => setEmail(String(v))} />
          <FieldInput field={{ name: 'password', label: 'Password', type: 'password', maxLength: 200 }} value={password} onChange={(v) => setPassword(String(v))} />
          <Link to="/forgot-password" className="flex min-h-11 items-center text-sm underline">Forgot your password?</Link>
          {problem && <p role="alert" className="rounded-lg border border-dirty bg-dirty/10 p-3 text-sm">{problem}</p>}
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</Button>
        </form>
      </main>
    </SiteLayout>
  );
}
