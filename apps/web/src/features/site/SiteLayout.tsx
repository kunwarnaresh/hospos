import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { currentAccount } from '@/lib/account';

export const linkButton = (primary = false) => cn(
  'inline-flex min-h-11 items-center justify-center rounded-lg border px-4 text-sm font-semibold',
  primary ? 'border-brand bg-brand text-brand-fg' : 'border-line bg-surface-2 text-fg hover:border-muted',
);

/** Full page links reload the app, which then starts in the right mode (account or demo). */
export function SiteLayout({ children }: { children: ReactNode }) {
  const account = currentAccount();
  return (
    <div className="h-full overflow-y-auto">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <Link to="/" className="mr-auto flex min-h-11 items-center text-xl font-black">HosPOS</Link>
        <nav aria-label="Site" className="flex flex-wrap gap-2">
          {account ? (
            <>
              <Link to="/account" className={linkButton()}>Account</Link>
              <a href="/pos/tables" className={linkButton(true)}>Open billing</a>
            </>
          ) : (
            <>
              <Link to="/login" className={linkButton()}>Log in</Link>
              <Link to="/signup" className={linkButton(true)}>Create account</Link>
            </>
          )}
        </nav>
      </header>
      {children}
      <footer className="border-t border-line px-4 py-6 text-center text-sm text-muted">HosPOS · Restaurant billing</footer>
    </div>
  );
}
