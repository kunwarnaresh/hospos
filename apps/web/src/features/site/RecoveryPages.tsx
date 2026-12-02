// Forgotten password and email confirmation. The emailed links carry their token
// after the #, which the browser never sends to the server by itself.
import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { FieldInput } from '@/features/admin/ui';
import { api, ApiFailure } from '@/lib/api';
import { lastBusinessId } from '@/lib/account';
import { linkButton, SiteLayout } from './SiteLayout';

/** One request: whether it is running or done, and what went wrong. */
function useRequest(path: string) {
  const [state, setState] = useState<{ busy?: boolean; done?: boolean; problem?: string }>({});
  const send = async (body: unknown) => {
    setState({ busy: true });
    try {
      await api(path, body);
      setState({ done: true });
    } catch (error) {
      setState({ problem: error instanceof ApiFailure ? error.message : 'Something went wrong. Try again.' });
    }
  };
  return { ...state, send };
}

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SiteLayout>
      <main className="mx-auto max-w-sm space-y-4 px-4 py-10">
        <h1 className="text-2xl font-bold">{title}</h1>
        {children}
      </main>
    </SiteLayout>
  );
}

const Problem = ({ text }: { text?: string }) =>
  text ? <p role="alert" className="rounded-lg border border-dirty bg-dirty/10 p-3 text-sm">{text}</p> : null;
const Done = ({ children }: { children: ReactNode }) =>
  <p role="status" className="rounded-xl border border-ok bg-ok/10 p-4">{children}</p>;
const NoLink = () => <Problem text="Open the full link from your email." />;

export function ForgotPasswordPage() {
  const [businessId, setBusinessId] = useState(lastBusinessId);
  const [email, setEmail] = useState('');
  const request = useRequest('/api/auth/forgot-password');
  return (
    <Page title="Reset your password">
      {request.done ? (
        <Done>If those details match an account, we have emailed a link. It works once, for 1 hour. Check your spam folder too.</Done>
      ) : (
        <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void request.send({ businessId, email }); }}>
          <FieldInput field={{ name: 'businessId', label: 'Business ID', type: 'text', maxLength: 63, hint: 'It is also in the email we sent when you signed up.' }}
            value={businessId} onChange={(v) => setBusinessId(String(v))} />
          <FieldInput field={{ name: 'email', label: 'Email', type: 'text', maxLength: 254 }} value={email} onChange={(v) => setEmail(String(v))} />
          <Problem text={request.problem} />
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={request.busy}>
            {request.busy ? 'Sending…' : 'Email me a link'}
          </Button>
        </form>
      )}
      <Link to="/login" className={linkButton()}>Back to log in</Link>
    </Page>
  );
}

export function ResetPasswordPage() {
  const token = useLocation().hash.slice(1);
  const [password, setPassword] = useState('');
  const request = useRequest('/api/auth/reset-password');
  return (
    <Page title="Choose a new password">
      {!token ? <NoLink /> : request.done ? (
        <>
          <Done>Your password is changed. Every browser has been signed out.</Done>
          <Link to="/login" className={linkButton(true)}>Log in</Link>
        </>
      ) : (
        <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void request.send({ token, password }); }}>
          <FieldInput field={{ name: 'password', label: 'New password', type: 'password', maxLength: 200, hint: 'At least 10 characters.' }}
            value={password} onChange={(v) => setPassword(String(v))} />
          <Problem text={request.problem} />
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={request.busy}>
            {request.busy ? 'Saving…' : 'Set new password'}
          </Button>
        </form>
      )}
      {!request.done && <Link to="/forgot-password" className={linkButton()}>Ask for a new link</Link>}
    </Page>
  );
}

/** Confirms on a button press, so a mail scanner opening the link does not use it up. */
export function VerifyEmailPage() {
  const token = useLocation().hash.slice(1);
  const request = useRequest('/api/auth/verify-email');
  return (
    <Page title="Confirm your email">
      {!token ? <NoLink /> : request.done ? <Done>Your email address is confirmed.</Done> : (
        <>
          <Problem text={request.problem} />
          <Button variant="primary" size="lg" className="w-full" disabled={request.busy} onClick={() => void request.send({ token })}>
            {request.busy ? 'Confirming…' : 'Confirm my email'}
          </Button>
        </>
      )}
      <Link to="/account" className={linkButton()}>Go to your account</Link>
    </Page>
  );
}
