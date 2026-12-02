import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes } from 'react-router';
import { PrintHost } from './components/PrintHost';
import { SignIn } from './components/SignIn';
import { Button } from './components/ui/button';
import { AdminPage } from './features/admin/AdminPage';
import { FloorPlanPage } from './features/floor/FloorPlanPage';
import { PosTerminal } from './features/terminal/PosTerminal';
import { account, STORAGE_NAME, usePos } from './store/posStore';
import { lockTerminal, startSync, syncNow, useSync } from './store/sync';
import { acquireTerminalLock } from './store/terminalLock';
import { useUi } from './store/uiStore';

type Startup = 'waiting' | 'loading' | 'ready' | 'unreachable' | 'signedOut' | 'failed';

const STARTUP_MESSAGE: Record<Exclude<Startup, 'ready'>, string> = {
  waiting: 'This POS is open in another tab. Close that tab to continue here.',
  loading: 'Loading saved data…',
  unreachable: 'Connect to the internet to load your restaurant for the first time.',
  signedOut: 'You are signed out.',
  failed: 'Saved data could not be loaded. Nothing has been changed. Reload to try again.',
};

/** Nothing may be edited until the saved state has loaded, or it would be overwritten. */
function useStartup(): Startup {
  const [startup, setStartup] = useState<Startup>('waiting');
  useEffect(() => {
    let live = true;
    const show = (next: Startup) => { if (live) setStartup(next); };
    void acquireTerminalLock(STORAGE_NAME).then(async () => {
      show('loading');
      await usePos.persist.rehydrate();
      if (!usePos.persist.hasHydrated()) return show('failed');
      // A business account must have its own data before anything is shown.
      if (account && usePos.getState().serverVersion === 0) {
        await syncNow();
        if (usePos.getState().serverVersion === 0) {
          const { connection, locked } = useSync.getState();
          if (connection === 'signedOut') return show('signedOut');
          if (!locked) return show('unreachable');
        }
      }
      show('ready');
    });
    return () => { live = false; };
  }, []);
  return startup;
}

function Notice({ role = 'status', children }: { role?: 'status' | 'alert'; children: React.ReactNode }) {
  return <div role={role} className="grid h-full place-content-center gap-3 p-6 text-center text-muted">{children}</div>;
}

export function PosApp() {
  const startup = useStartup();
  const superseded = useUi((s) => s.superseded);
  const unlocked = useUi((s) => s.unlocked);
  const requireSignIn = usePos((s) => s.data.settings.requireSignIn);
  const outletName = usePos((s) => s.data.outlet.outletName);
  const serverVersion = usePos((s) => s.serverVersion);
  const serverLocked = useSync((s) => s.locked);
  const ready = startup === 'ready';
  const locked = ready && !superseded && ((requireSignIn && !unlocked) || serverLocked);

  useEffect(() => (ready ? startSync() : undefined), [ready]);
  // Opening a terminal that asks for a PIN also locks it on the server.
  useEffect(() => {
    if (account && ready && requireSignIn && !useUi.getState().unlocked && !useSync.getState().locked) void lockTerminal();
  }, [ready, requireSignIn]);

  if (startup !== 'ready') {
    return (
      <Notice>
        <p>{STARTUP_MESSAGE[startup]}</p>
        {startup === 'unreachable' && <Button variant="primary" onClick={() => window.location.reload()}>Try again</Button>}
        {startup === 'signedOut' && <Link to="/login" className="underline">Log in</Link>}
      </Notice>
    );
  }

  // Nothing else is shown, so no further change can be made and then lost.
  if (superseded) {
    return (
      <Notice role="alert">
        <p className="text-lg font-bold text-fg">This data was opened in another tab.</p>
        <p>The last change made here was not saved. Reload to continue with the latest orders.</p>
        <Button variant="primary" size="lg" onClick={() => window.location.reload()}>Reload</Button>
      </Notice>
    );
  }

  if (locked) {
    return (
      <main className="grid h-full place-items-center overflow-y-auto p-4">
        <div className="w-full max-w-sm space-y-4">
          <h1 className="text-center text-xl font-bold">{account && serverVersion === 0 ? account.businessName : outletName}</h1>
          <p className="text-center text-sm text-muted">Sign in to continue.</p>
          {account && serverVersion === 0
            ? <p role="alert" className="text-center text-sm">This terminal was locked before its data arrived. <Link to="/account" className="underline">Open Account</Link> and sign in again.</p>
            : <SignIn />}
        </div>
      </main>
    );
  }

  return (
    <>
      <Routes>
        <Route path="/pos/tables" element={<FloorPlanPage />} />
        <Route path="/pos/terminal/:tableId" element={<PosTerminal />} />
        <Route path="/admin/:section?" element={<AdminPage />} />
        <Route path="*" element={<Navigate to="/pos/tables" replace />} />
      </Routes>
      <PrintHost />
    </>
  );
}
