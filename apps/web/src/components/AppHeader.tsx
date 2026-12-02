import { ROLE_LABELS } from '@hospos/shared';
import { LayoutGrid, Lock, Moon, Printer, Settings, ShoppingBag, Sun, UserRound, Wifi, WifiOff } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { ADMIN_SECTIONS } from '@/features/admin/sections';
import { useOnline } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { account, usePos } from '@/store/posStore';
import { lockTerminal, useSync } from '@/store/sync';
import { useUi } from '@/store/uiStore';
import { SignIn } from './SignIn';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';

const navClass = ({ isActive }: { isActive: boolean }) =>
  cn('flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold max-sm:px-2.5',
    isActive ? 'bg-surface-2 text-fg shadow-[inset_0_-2px_0_var(--brand)]' : 'text-muted hover:bg-surface-2 hover:text-fg');

/** Where a business account's changes have got to. */
function SyncStatus({ online, waiting }: { online: boolean; waiting: number }) {
  const connection = useSync((s) => s.connection);
  if (connection === 'signedOut') {
    return <Link to="/account" className="font-bold text-dirty underline">Signed out · {waiting} not sent</Link>;
  }
  if (!online || connection === 'offline') return <span className="text-busy">Offline · {waiting} waiting</span>;
  return <span>{waiting > 0 ? `Sending ${waiting}…` : <>All saved<span className="max-xl:sr-only"> to your account</span></>}</span>;
}

export function AppHeader({ children }: { children?: ReactNode }) {
  const outletName = usePos((s) => s.data.outlet.outletName);
  const staff = usePos((s) => s.data.staff[s.data.currentStaffId]);
  const queued = usePos((s) => s.outbox.length);
  const resetDemo = usePos((s) => s.resetDemo);
  const isDemo = usePos((s) => s.data.outlet.isDemo);
  const { theme, toggleTheme, autoPrint, toggleAutoPrint } = useUi();
  const online = useOnline();
  const hasAdmin = usePos((s) => ADMIN_SECTIONS.some((section) => section.allowed(s.data)));
  const requireSignIn = usePos((s) => s.data.settings.requireSignIn);
  const setUnlocked = useUi((s) => s.setUnlocked);
  const [switching, setSwitching] = useState(false);

  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2 max-lg:gap-x-2 max-sm:gap-x-1 border-b border-line bg-surface px-3 py-2">
      <p className="font-bold leading-tight max-sm:sr-only short:sr-only">{outletName}</p>
      <nav className="flex gap-1">
        <NavLink to="/pos/tables" className={navClass}><LayoutGrid className="size-4" /><span className="max-sm:sr-only">Tables</span></NavLink>
        <NavLink to="/pos/terminal/counter" className={navClass}><ShoppingBag className="size-4" /><span className="max-sm:sr-only">Counter</span></NavLink>
        {hasAdmin && <NavLink to="/admin" className={navClass}><Settings className="size-4" /><span className="max-sm:sr-only">Admin</span></NavLink>}
      </nav>
      {/* Below desktop width the page's extras take their own row instead of being squeezed. */}
      {children && <div className="order-last flex min-w-0 basis-full items-center gap-2 xl:order-none xl:flex-1 xl:basis-0">{children}</div>}
      <p className={cn('ml-auto flex items-center gap-1 text-xs font-semibold', online ? 'text-muted' : 'text-busy')} role="status">
        {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
        {account ? <SyncStatus online={online} waiting={queued} /> : (
          // A phone has room for the icon and count only; "Offline" is always spelled out.
          <span><span className={online ? 'max-sm:sr-only' : undefined}>{online ? 'Online' : 'Offline'} · </span>{queued} saved<span className="max-xl:sr-only"> on this device</span></span>
        )}
      </p>
      <Button variant="ghost" onClick={() => setSwitching(true)} aria-label="Switch user"
        title={staff ? `${staff.fullName} · ${ROLE_LABELS[staff.role]}` : undefined} className="px-2 max-sm:size-11 max-sm:px-0">
        <UserRound className="size-5 shrink-0" />
        <span className="text-left text-xs leading-tight max-xl:sr-only">
          {staff?.fullName}<span className="block font-normal">{staff && ROLE_LABELS[staff.role]}</span>
        </span>
      </Button>
      {requireSignIn && (
        <Button size="icon" variant="ghost" aria-label="Lock" onClick={() => {
          if (!account) setUnlocked(false);
          else void lockTerminal().then((problem) => { if (problem) useUi.getState().toast('error', problem); });
        }}><Lock className="size-5" /></Button>
      )}
      {isDemo && staff?.role === 'OWNER' && (
        <Button size="sm" variant="ghost" className="max-lg:hidden"
          onClick={() => { if (window.confirm('Discard all changes and reload the sample data?')) resetDemo(); }}>
          <span>Reset demo</span>
        </Button>
      )}
      <Button size="icon" variant="ghost" onClick={toggleAutoPrint} aria-label="Auto-print kitchen tickets" aria-pressed={autoPrint}
        title={`Auto-print kitchen tickets: ${autoPrint ? 'on' : 'off'}`}>
        <Printer className={cn('size-5', autoPrint ? 'text-ok' : 'opacity-40')} />
      </Button>
      <Button size="icon" variant="ghost" onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
        {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
      </Button>
      {switching && (
        <Modal open onClose={() => setSwitching(false)} title="Switch user">
          <SignIn onDone={() => setSwitching(false)} />
          <p className="mt-4 border-t border-line pt-3 text-center text-sm">
            {account
              ? <Link to="/account" className="inline-flex min-h-11 items-center underline">Account and billing</Link>
              : <Link to="/" className="inline-flex min-h-11 items-center underline">This is the demo. Go to the home page</Link>}
          </p>
        </Modal>
      )}
    </header>
  );
}
