// Keeps a business account's terminal in step with the server. Work carries on
// while offline: changes wait in the outbox and are sent when the server is back.
import type { Id } from '@hospos/shared';
import type { PosData } from '@hospos/domain';
import { create } from 'zustand';
import { api, ApiFailure } from '@/lib/api';
import { forgetAccount } from '@/lib/account';
import { account, usePos } from './posStore';
import { useUi } from './uiStore';

export type Connection = 'connecting' | 'online' | 'offline' | 'signedOut';

export const useSync = create<{ connection: Connection; locked: boolean }>(() => ({ connection: 'connecting', locked: false }));

type SyncReply =
  | { locked: true }
  | { locked: false; version: number; results: Array<{ id: Id; ok: boolean; error?: string }>; data?: PosData };

const BATCH = 100;
const POLL_MS = 4000;

async function exchange(): Promise<void> {
  for (;;) {
    const { outbox, serverVersion } = usePos.getState();
    const operations = outbox.slice(0, BATCH);
    const reply = await api<SyncReply>('/api/pos/sync', { version: serverVersion, operations });
    if (reply.locked) {
      useSync.setState({ connection: 'online', locked: true });
      useUi.getState().setUnlocked(false);
      return;
    }
    usePos.getState().receive(reply.version, reply.data, new Set(reply.results.map((r) => r.id)));
    useSync.setState({ connection: 'online', locked: false });
    for (const refused of reply.results.filter((r) => !r.ok)) {
      useUi.getState().toast('error', `A change was not accepted: ${refused.error}`);
    }
    // Stop unless a full batch left more behind.
    if (operations.length < BATCH) return;
  }
}

let running: Promise<boolean> | null = null;
let again = false;

/** Sends waiting changes and fetches news. Resolves true if the server answered. */
export function syncNow(): Promise<boolean> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await exchange();
      } while (again);
      return true;
    } catch (error) {
      if (!(error instanceof ApiFailure)) throw error;
      useSync.setState({ connection: error.status === 401 ? 'signedOut' : 'offline' });
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Starts syncing for as long as the POS is open. Returns a function that stops it. */
export function startSync(): () => void {
  if (!account) return () => {};
  let soon: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = usePos.subscribe((state, before) => {
    if (state.outbox.length <= before.outbox.length) return;
    clearTimeout(soon);
    soon = setTimeout(() => void syncNow(), 150);
  });
  const poll = setInterval(() => void syncNow(), POLL_MS);
  const wake = () => void syncNow();
  window.addEventListener('online', wake);
  void syncNow();
  return () => {
    unsubscribe();
    clearTimeout(soon);
    clearInterval(poll);
    window.removeEventListener('online', wake);
  };
}

/** Changes made so far must reach the server under the person who made them. */
async function flush(): Promise<string | null> {
  // A request already under way may have started before the newest change.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!(await syncNow())) break;
    if (usePos.getState().outbox.length === 0 || useSync.getState().locked) return null;
  }
  return 'Changing user needs a connection to the server.';
}

const message = (error: unknown) => (error instanceof ApiFailure ? error.message : 'Something went wrong.');

/** Signs a staff member in on this terminal. Returns what went wrong, or null. */
export async function switchUser(staffId: Id, pin: string): Promise<string | null> {
  const problem = await flush();
  if (problem) return problem;
  try {
    const reply = await api<{ version: number; data: PosData }>('/api/pos/acting', { staffId, pin });
    usePos.getState().receive(reply.version, reply.data, new Set());
    useSync.setState({ locked: false, connection: 'online' });
    useUi.getState().setUnlocked(true);
    return null;
  } catch (error) {
    return message(error);
  }
}

/** Locks the terminal on the server, so nothing can be done until a PIN is entered. */
export async function lockTerminal(): Promise<string | null> {
  const problem = await flush();
  if (problem) return problem;
  try {
    await api('/api/pos/lock', {});
    useSync.setState({ locked: true });
    useUi.getState().setUnlocked(false);
    return null;
  } catch (error) {
    return message(error);
  }
}

/** Ends the session and removes the business's data from this browser. */
export async function signOut(): Promise<string | null> {
  try {
    await api('/api/auth/logout', {});
  } catch (error) {
    return message(error);
  }
  await usePos.persist.clearStorage();
  forgetAccount();
  return null;
}
