import { hashPin, type Id, type IsoDateTime } from '@hospos/shared';
import { produce } from 'immer';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { currentAccount } from '@/lib/account';
import { uuid } from '@/lib/uuid';
import { currentStaff, isActiveStaff, refusal } from '@hospos/domain';
import { DomainError, type PosData } from '@hospos/domain';
import { allCommands, type Commands } from '@hospos/domain';
import { createDemoData } from '@hospos/domain';
import { offlineStorage } from './storage';
import { useUi } from './uiStore';
import { backupProblem, DATA_VERSION, hasShape, upgradeSaved } from '@hospos/domain';

/** A change waiting to reach the server. Replaying args with the same ids is deterministic. */
export interface SyncOperation {
  id: Id;
  command: keyof Commands;
  args: unknown;
  generatedIds: Id[];
  createdAt: IsoDateTime;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** Set when signed in to a business; the server then holds the data. */
export const account = currentAccount();

/** Where this browser keeps the data. Each business has its own, apart from the demo. */
export const STORAGE_NAME = account ? `hospos-account:${account.tenantId}` : 'hospos-pos';

const ACCOUNT_ONLY = 'Not available for a business account.';

export interface PosState {
  data: PosData;
  outbox: SyncOperation[];
  /** The server version `data` was last built from; 0 until it has been fetched. */
  serverVersion: number;
  /** Takes the server's data, then re-applies changes it has not seen yet. */
  receive: (version: number, data: PosData | undefined, handled: ReadonlySet<Id>) => void;
  /** Checks the user's role, applies a command atomically, persists it and queues it for sync. */
  run: <K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]) => Result<ReturnType<Commands[K]>>;
  /** Switches the signed-in staff member. Not queued: it is not business data. */
  signIn: (staffId: Id, pin: string) => Result<null>;
  /** Owner only. The whole of the saved data as text. */
  exportBackup: () => Result<string>;
  /** Owner only. Replaces everything with the contents of a backup. */
  restoreBackup: (file: string) => Result<null>;
  /** Owner only. */
  resetDemo: () => Result<null>;
}

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;
const attempts = { failed: 0, lockedUntil: 0 };

/** Runs a command on `data` with fixed ids and time. Throws DomainError if it is not allowed. */
function execute<T>(data: PosData, command: keyof Commands, args: unknown, now: Date, newId: () => Id) {
  // Each command accepts its own argument type; callers are typed where they call.
  const handler = allCommands[command] as unknown as (ctx: { d: PosData; now: Date; newId: () => Id }, a: unknown) => T;
  let value!: T;
  const next = produce(data, (d) => {
    value = handler({ d: d as PosData, now, newId }, structuredClone(args));
  });
  return { data: next, value };
}

/** Applies a queued change again, exactly as before. One that no longer fits is left to the server to refuse. */
function replay(data: PosData, op: SyncOperation): PosData {
  const ids = [...op.generatedIds];
  try {
    return execute(data, op.command, op.args, new Date(op.createdAt), () => ids.shift() ?? uuid()).data;
  } catch (error) {
    if (error instanceof DomainError) return data;
    throw error;
  }
}

const refuse = (error: string) => ({ ok: false, error }) as const;
const done = <T>(value: T) => ({ ok: true, value }) as const;
const ownerOnly = (data: PosData) => (currentStaff(data)?.role === 'OWNER' ? null : refuse('Only an owner can do this.'));

export const usePos = create<PosState>()(
  persist(
    (setState, getState) => ({
      data: createDemoData(),
      outbox: [],
      serverVersion: 0,
      receive: (version, data, handled) => {
        const outbox = getState().outbox.filter((op) => !handled.has(op.id));
        setState(data
          ? { data: outbox.reduce(replay, data), outbox, serverVersion: version }
          : { outbox, serverVersion: version });
      },
      run: <K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]) => {
        const now = new Date();
        const generatedIds: Id[] = [];
        const newId = () => {
          const id = uuid();
          generatedIds.push(id);
          return id;
        };
        const denied = refusal(getState().data, command);
        if (denied) return refuse(denied);
        try {
          const { data, value } = execute<ReturnType<Commands[K]>>(getState().data, command, args, now, newId);
          if (data !== getState().data) {
            setState({
              data,
              outbox: [...getState().outbox, {
                id: uuid(), command, args, generatedIds, createdAt: now.toISOString(),
              }],
            });
          }
          return done(value);
        } catch (error) {
          if (error instanceof DomainError) return refuse(error.message);
          throw error;
        }
      },
      signIn: (staffId, pin) => {
        const now = Date.now();
        if (now < attempts.lockedUntil) {
          return refuse(`Too many wrong PINs. Wait ${Math.ceil((attempts.lockedUntil - now) / 1000)} seconds.`);
        }
        const { data } = getState();
        const staff = data.staff[staffId];
        if (!staff?.pinHash || !staff.pinSalt || !isActiveStaff(staff) || hashPin(pin, staff.pinSalt) !== staff.pinHash) {
          attempts.failed += 1;
          if (attempts.failed >= MAX_ATTEMPTS) {
            attempts.failed = 0;
            attempts.lockedUntil = now + LOCKOUT_MS;
          }
          return refuse('Wrong PIN.');
        }
        attempts.failed = 0;
        if (staffId !== data.currentStaffId) setState({ data: { ...data, currentStaffId: staffId } });
        useUi.getState().setUnlocked(true);
        return done(null);
      },
      exportBackup: () => {
        const { data, outbox } = getState();
        // The server holds the real data, including what this browser is not given.
        if (account) return refuse(ACCOUNT_ONLY);
        return ownerOnly(data) ?? done(JSON.stringify({ app: 'hospos', version: DATA_VERSION, data, outbox }));
      },
      restoreBackup: (file) => {
        const { data } = getState();
        const denied = account ? refuse(ACCOUNT_ONLY) : ownerOnly(data);
        if (denied) return denied;
        const invalid = refuse('The file is not a HosPOS backup.');
        let backup: { app?: unknown; version?: unknown; data?: unknown; outbox?: unknown } | null;
        try {
          backup = JSON.parse(file) as typeof backup;
        } catch {
          return invalid;
        }
        if (backup?.app !== 'hospos' || !Array.isArray(backup.outbox)) return invalid;
        if (backup.version !== DATA_VERSION) {
          if (typeof backup.version !== 'number' || backup.version > DATA_VERSION) return refuse('This backup is from a different version.');
          try {
            upgradeSaved(backup, backup.version, uuid);
          } catch {
            return refuse('This backup is from a different version.');
          }
        }
        const problem = backupProblem(backup.data, data);
        if (problem) return refuse(problem);
        const restored = backup.data as PosData;
        // Stay signed in as an owner who exists in the restored data.
        const owner = Object.values(restored.staff).find((s) => s.id === data.currentStaffId && s.role === 'OWNER')
          ?? Object.values(restored.staff).find((s) => s.role === 'OWNER' && isActiveStaff(s) && s.pinHash)!;
        setState({ data: { ...restored, currentStaffId: owner.id }, outbox: backup.outbox as SyncOperation[] });
        useUi.getState().setUnlocked(false);
        return done(null);
      },
      resetDemo: () => {
        const denied = account ? refuse(ACCOUNT_ONLY) : ownerOnly(getState().data);
        if (denied) return denied;
        setState({ data: createDemoData(), outbox: [] });
        return done(null);
      },
    }),
    {
      name: STORAGE_NAME,
      version: DATA_VERSION,
      // App loads the saved state only after this tab holds the terminal lock.
      skipHydration: true,
      storage: createJSONStorage(() => offlineStorage({
        onWriteError: (error) => {
          console.error(error);
          useUi.getState().toast('error', 'Could not save to this device. Recent changes may be lost on reload.');
        },
        onSuperseded: () => useUi.getState().supersede(),
      })),
      partialize: ({ data, outbox, serverVersion }) => ({ data, outbox, serverVersion }),
      migrate: (saved, version) => upgradeSaved(saved, version, uuid) as PosState,
      merge: (saved, current) => {
        if (saved === undefined) return current;
        const { data, outbox, serverVersion = 0 } = (saved ?? {}) as Partial<PosState>;
        if (!hasShape(data, current.data) || !Array.isArray(outbox)) throw new Error('Saved data has an unexpected shape.');
        return { ...current, data, outbox, serverVersion };
      },
    },
  ),
);

/** Runs a command and surfaces any rejection to the operator. */
export function act<K extends keyof Commands>(command: K, args: Parameters<Commands[K]>[1]) {
  const result = usePos.getState().run(command, args);
  if (!result.ok) useUi.getState().toast('error', result.error);
  return result;
}
