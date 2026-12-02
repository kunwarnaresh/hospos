import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { FieldInput } from '@/features/admin/ui';
import { api, ApiFailure, type AccountDetails } from '@/lib/api';
import { currentAccount, forgetAccount } from '@/lib/account';
import { signOut } from '@/store/sync';
import { STORAGE_NAME, usePos } from '@/store/posStore';
import { peekSaved } from '@/store/storage';
import { useUi } from '@/store/uiStore';
import { linkButton, SiteLayout } from './SiteLayout';

const words = (value: string) => value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, ' ');
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

function PasswordForm() {
  const toast = useUi((s) => s.toast);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  return (
    <form className="space-y-3" noValidate onSubmit={async (e) => {
      e.preventDefault();
      try {
        await api('/api/account/password', { current, next });
        setCurrent('');
        setNext('');
        toast('success', 'Password changed. Other browsers have been signed out.');
      } catch (error) {
        toast('error', error instanceof ApiFailure ? error.message : 'Something went wrong.');
      }
    }}>
      <FieldInput field={{ name: 'current', label: 'Current password', type: 'password', maxLength: 200 }} value={current} onChange={(v) => setCurrent(String(v))} />
      <FieldInput field={{ name: 'next', label: 'New password', type: 'password', maxLength: 200, hint: 'At least 10 characters.' }} value={next} onChange={(v) => setNext(String(v))} />
      <Button type="submit" disabled={!current || !next}>Change password</Button>
    </form>
  );
}

function ConfirmEmail({ email }: { email: string }) {
  const toast = useUi((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      await api('/api/account/send-verification', {});
      toast('success', 'Link sent. Check your inbox and spam folder.');
    } catch (error) {
      toast('error', error instanceof ApiFailure ? error.message : 'Something went wrong.');
    }
    setBusy(false);
  };
  return (
    <section aria-label="Email confirmation" className="space-y-2 rounded-xl border border-busy bg-busy/10 p-4">
      <p>Confirm your email address: open the link we sent to <b className="break-all">{email}</b>. It lets you recover your password.</p>
      <Button disabled={busy} onClick={() => void send()}>Send the link again</Button>
    </section>
  );
}

export function AccountPage() {
  const memory = currentAccount();
  const welcome = useSearchParams()[0].has('welcome');
  const toast = useUi((s) => s.toast);
  const [details, setDetails] = useState<AccountDetails | null>(null);
  const [problem, setProblem] = useState<ApiFailure | null>(null);
  // Read once on arrival: changes still waiting would be lost by signing out.
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    if (!memory) return;
    api<AccountDetails>('/api/account').then(setDetails, (error: ApiFailure) => setProblem(error));
    // Loading the store here would take the data from a POS open in another tab.
    if (usePos.persist.hasHydrated()) setWaiting(usePos.getState().outbox.length);
    else void peekSaved(STORAGE_NAME).then((saved) =>
      setWaiting((JSON.parse(saved ?? '{}') as { state?: { outbox?: unknown[] } }).state?.outbox?.length ?? 0));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!memory) return <Navigate to="/login" replace />;
  const daysLeft = details ? Math.ceil((Date.parse(details.business.trialEndsAt) - Date.now()) / 86_400_000) : 0;

  const leave = async () => {
    if (waiting > 0 && !window.confirm(`${waiting} change(s) have not reached the server and will be lost. Sign out anyway?`)) return;
    const failed = await signOut();
    if (failed) toast('error', failed);
    else window.location.assign('/');
  };

  return (
    <SiteLayout>
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">
        <h1 className="text-2xl font-bold">Account and billing</h1>
        {welcome && details && (
          <p role="status" className="rounded-xl border border-ok bg-ok/10 p-4">
            Your account is ready. <b>Write down your Business ID: {details.business.businessId}</b>. You need it with your email and password to log in.
          </p>
        )}
        {problem && (
          <div role="alert" className="space-y-2 rounded-xl border border-busy bg-busy/10 p-4">
            <p>{problem.status === 401 ? 'You have been signed out.' : problem.message}</p>
            {problem.status === 401 && <Link to="/login" className={linkButton(true)} onClick={forgetAccount}>Log in again</Link>}
          </div>
        )}
        {!details && !problem && <p role="status" className="text-muted">Loading your account…</p>}
        {details && (
          <>
            {!details.user.emailVerified && <ConfirmEmail email={details.user.email} />}
            <a href="/pos/tables" className={linkButton(true)}>Open billing</a>

            <section aria-label="Business" className="rounded-xl border border-line bg-surface p-4">
              <h2 className="mb-2 text-lg font-bold">{details.business.name}</h2>
              <dl className="grid grid-cols-[10rem_1fr] gap-y-1 text-sm">
                <dt className="text-muted">Business ID</dt><dd className="break-all font-bold">{details.business.businessId}</dd>
                <dt className="text-muted">Owner</dt><dd>{details.user.name}</dd>
                <dt className="text-muted">Email</dt>
                <dd className="break-all">{details.user.email} · {details.user.emailVerified ? 'confirmed' : 'not confirmed'}</dd>
              </dl>
            </section>

            <section aria-label="Plan" className="rounded-xl border border-line bg-surface p-4">
              <h2 className="mb-2 text-lg font-bold">Plan</h2>
              <dl className="grid grid-cols-[10rem_1fr] gap-y-1 text-sm">
                <dt className="text-muted">Plan</dt><dd>{words(details.business.plan)}</dd>
                <dt className="text-muted">Status</dt><dd>{words(details.business.status)}</dd>
                {details.business.status === 'TRIAL' && (
                  <>
                    <dt className="text-muted">Trial ends</dt>
                    <dd>{day(details.business.trialEndsAt)} ({daysLeft > 0 ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : 'ended'})</dd>
                  </>
                )}
              </dl>
              <p className="mt-2 text-sm text-muted">Online payment is not set up yet, so there is nothing to pay.</p>
            </section>

            <section aria-label="Terminals" className="rounded-xl border border-line bg-surface p-4">
              <h2 className="mb-2 text-lg font-bold">Terminals</h2>
              <ul className="text-sm">
                {details.devices.map((d) => (
                  <li key={d.code} className="flex justify-between border-b border-line py-1 last:border-0">
                    <span><b>{d.code}</b>{d.code === details.deviceCode && ' · this browser'}</span>
                    <span className="text-muted">since {day(d.since)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-muted">Each browser that logs in is a terminal with its own invoice series.</p>
            </section>

            <section aria-label="Password" className="rounded-xl border border-line bg-surface p-4">
              <h2 className="mb-2 text-lg font-bold">Password</h2>
              <PasswordForm />
            </section>

            <Button variant="danger" size="lg" onClick={() => void leave()}>Sign out of this browser</Button>
          </>
        )}
      </main>
    </SiteLayout>
  );
}
