// Applies what terminals did to the restaurant's shared data. The server is the
// authority: each operation is checked again, with the signed-in staff member's
// role, and run through the same domain rules as in the browser.
import { randomUUID } from 'node:crypto';
import { allCommands, DomainError, refusal, type Commands, type PosData } from '@hospos/domain';
import { produce } from 'immer';
import { isUuid, withTenant, type Db, type Tx } from '../db';
import { signedOut } from '../errors';
import type { Session } from '../sessions';
import { loadRecords, RECORD_COLLECTIONS, saveRecords } from './records';
import { SCHEMAS } from './schemas';

export interface Operation {
  id: string;
  command: string;
  args: unknown;
  generatedIds: string[];
  createdAt: string;
}

export interface OperationResult { id: string; ok: boolean; error?: string }

export interface Snapshot { version: number; data: PosData }

/** A terminal may have been offline for this long; older clocks are not trusted. */
const MAX_AGE_MS = 7 * 86_400_000;
const MAX_AHEAD_MS = 5 * 60_000;

interface Device { sequences: Record<string, number>; counterOrderId: string | null }

// The last data read for each outlet, reused while its version is unchanged.
const cache = new Map<string, { version: number; data: PosData }>();
const MAX_CACHED = 200;

function remember(key: string, version: number, data: PosData) {
  cache.delete(key);
  cache.set(key, { version, data });
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
}

async function readWorkspace(tx: Tx, session: Session, lock: boolean) {
  const { rows } = await tx.query(
    `SELECT version FROM pos_workspaces WHERE tenant_id = $1 AND outlet_id = $2 ${lock ? 'FOR UPDATE' : 'FOR SHARE'}`,
    [session.tenantId, session.outletId],
  );
  if (!rows[0]) throw signedOut();
  const version = Number((rows[0] as { version: string }).version);
  const key = `${session.tenantId}:${session.outletId}`;
  const cached = cache.get(key);
  const data = cached?.version === version ? cached.data : await loadRecords(tx, session);
  const found = await tx.query(
    `SELECT sequences, counter_order_id FROM pos_devices
      WHERE tenant_id = $1 AND outlet_id = $2 AND device_code = $3 ${lock ? 'FOR UPDATE' : ''}`,
    [session.tenantId, session.outletId, session.deviceCode],
  );
  const row = found.rows[0] as { sequences: Record<string, number>; counter_order_id: string | null };
  const device: Device = { sequences: row.sequences, counterOrderId: row.counter_order_id };
  return { key, version, data, device };
}

/** The data as one terminal sees it. PIN digests never leave the server. */
export function viewFor(data: PosData, session: Session, device: Device): PosData {
  const staff = Object.fromEntries(Object.entries(data.staff).map(([id, s]) => [
    id, s.pinHash ? { ...s, pinHash: 'set', pinSalt: 'server' } : s,
  ]));
  return {
    ...data, staff, currentStaffId: session.actingStaffId ?? '', deviceCode: session.deviceCode,
    sequences: device.sequences, counterOrderId: device.counterOrderId,
  };
}

/** Details that must not be kept in the operation log. */
function redact(args: unknown): unknown {
  if (!args || typeof args !== 'object') return args ?? null;
  const copy = { ...(args as Record<string, unknown>) };
  delete copy.pinHash;
  delete copy.pinSalt;
  return copy;
}

function allIds(data: PosData): Set<string> {
  const ids = new Set<string>(data.recipe.map((r) => r.id));
  for (const collection of RECORD_COLLECTIONS) for (const id of Object.keys(data[collection] ?? {})) ids.add(id);
  return ids;
}

function apply(data: PosData, device: Device, session: Session, op: Operation, now: Date) {
  const refused = (error: string) => ({ data, device, error });
  if (!Object.hasOwn(SCHEMAS, op.command)) return refused('That action is not known to the server.');
  const command = op.command as keyof Commands;
  const parsed = SCHEMAS[command].safeParse(op.args);
  if (!parsed.success) return refused('The information sent was not valid.');

  const view: PosData = {
    ...data, currentStaffId: session.actingStaffId!, deviceCode: session.deviceCode,
    sequences: device.sequences, counterOrderId: device.counterOrderId,
  };
  const denied = refusal(view, command);
  if (denied) return refused(denied);

  // The terminal chose ids for new records. One already in use would overwrite a record.
  let taken: Set<string> | undefined;
  const offered = [...op.generatedIds];
  const newId = () => {
    taken ??= allIds(data);
    let id = offered.shift();
    if (!isUuid(id) || taken.has(id)) id = randomUUID();
    taken.add(id);
    return id;
  };
  const made = new Date(op.createdAt);
  const age = now.getTime() - made.getTime();
  const at = age <= MAX_AGE_MS && age >= -MAX_AHEAD_MS ? made : now;

  const handler = allCommands[command] as unknown as (ctx: { d: PosData; now: Date; newId: () => string }, args: unknown) => void;
  try {
    const next = produce(view, (d) => {
      handler({ d: d as PosData, now: at, newId }, parsed.data);
    });
    return {
      data: { ...next, currentStaffId: '', deviceCode: '', sequences: data.sequences, counterOrderId: null },
      device: { sequences: next.sequences, counterOrderId: next.counterOrderId },
      error: null,
    };
  } catch (error) {
    if (error instanceof DomainError) return refused(error.message);
    console.error(`Operation ${command} failed`, error);
    return refused('The server could not apply that change.');
  }
}

export type SyncResponse =
  | { locked: true }
  | { locked: false; version: number; results: OperationResult[]; data?: PosData };

/**
 * Applies the terminal's operations in order. The workspace row stays locked
 * meanwhile, so terminals of one restaurant take turns and numbers never repeat.
 */
export async function sync(db: Db, session: Session, knownVersion: number, operations: Operation[]): Promise<SyncResponse> {
  if (!session.actingStaffId) return { locked: true };
  const outcome = await withTenant(db, session.tenantId, async (tx) => {
    const workspace = await readWorkspace(tx, session, operations.length > 0);
    let { data, device } = workspace;
    const results: OperationResult[] = [];
    const now = new Date();

    for (const op of operations) {
      const done = await tx.query(
        'SELECT accepted, error FROM pos_operations WHERE tenant_id = $1 AND outlet_id = $2 AND op_id = $3',
        [session.tenantId, session.outletId, op.id],
      );
      const previous = done.rows[0] as { accepted: boolean; error: string | null } | undefined;
      // Sent again because the reply was lost: answer as before, change nothing.
      if (previous) {
        results.push({ id: op.id, ok: previous.accepted, ...(previous.error ? { error: previous.error } : {}) });
        continue;
      }
      const applied = apply(data, device, session, op, now);
      data = applied.data;
      device = applied.device;
      results.push({ id: op.id, ok: !applied.error, ...(applied.error ? { error: applied.error } : {}) });
      await tx.query(
        `INSERT INTO pos_operations (tenant_id, outlet_id, op_id, device_code, staff_id, command, args, accepted, error, made_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [session.tenantId, session.outletId, op.id, session.deviceCode, session.actingStaffId,
          op.command.slice(0, 60), JSON.stringify(redact(op.args)), !applied.error, applied.error, op.createdAt],
      );
    }

    let version = workspace.version;
    if (data !== workspace.data || device !== workspace.device) {
      await saveRecords(tx, session, workspace.data, data);
      await tx.query(
        `UPDATE pos_devices SET sequences = $4, counter_order_id = $5
          WHERE tenant_id = $1 AND outlet_id = $2 AND device_code = $3`,
        [session.tenantId, session.outletId, session.deviceCode, JSON.stringify(device.sequences), device.counterOrderId],
      );
      version += 1;
      await tx.query('UPDATE pos_workspaces SET version = $3 WHERE tenant_id = $1 AND outlet_id = $2',
        [session.tenantId, session.outletId, version]);
    }
    // The terminal needs fresh data if it is behind, or if something it did was refused.
    const stale = knownVersion !== version || results.some((r) => !r.ok);
    return {
      key: workspace.key, version, data,
      response: { locked: false as const, version, results, ...(stale ? { data: viewFor(data, session, device) } : {}) },
    };
  });
  // Only remember data once it is safely committed.
  remember(outcome.key, outcome.version, outcome.data);
  return outcome.response;
}

/** The whole shared data, with real PIN digests. For server use only. */
export async function readData(db: Db, session: Session) {
  return withTenant(db, session.tenantId, (tx) => readWorkspace(tx, session, false));
}

/** The pretend terminal that orders from delivery apps are numbered under. */
export const ONLINE_DEVICE = 'ONL';

/**
 * Applies a change that came from outside a terminal, such as a delivery-app order.
 * `opId` makes it safe to receive twice: a repeat returns the first outcome.
 */
export async function applyFromServer<T>(
  db: Db, scope: { tenantId: string; outletId: string }, opId: string, command: string, args: unknown,
  change: (ctx: { d: PosData; now: Date; newId: () => string }) => T,
): Promise<{ ok: true; value: T | null } | { ok: false; error: string }> {
  const session = { ...scope, id: '', userId: '', deviceCode: ONLINE_DEVICE, actingStaffId: null } satisfies Session;
  const outcome = await withTenant(db, scope.tenantId, async (tx) => {
    // The device row must exist before the workspace read locks it.
    await tx.query(
      `INSERT INTO pos_devices (tenant_id, outlet_id, device_code, device_key) VALUES ($1, $2, $3, $4)
       ON CONFLICT (tenant_id, outlet_id, device_code) DO NOTHING`,
      [scope.tenantId, scope.outletId, ONLINE_DEVICE, randomUUID()],
    );
    const workspace = await readWorkspace(tx, session, true);
    const done = await tx.query(
      'SELECT accepted, error FROM pos_operations WHERE tenant_id = $1 AND outlet_id = $2 AND op_id = $3',
      [scope.tenantId, scope.outletId, opId],
    );
    const previous = done.rows[0] as { accepted: boolean; error: string | null } | undefined;
    if (previous) return { result: previous.accepted ? { ok: true as const, value: null } : { ok: false as const, error: previous.error ?? '' } };

    const { data, device } = workspace;
    const now = new Date();
    const view: PosData = { ...data, currentStaffId: '', deviceCode: ONLINE_DEVICE, sequences: device.sequences, counterOrderId: null };
    let value: T | undefined;
    let error: string | null = null;
    let next = view;
    try {
      next = produce(view, (d) => { value = change({ d: d as PosData, now, newId: randomUUID }); });
    } catch (failure) {
      if (!(failure instanceof DomainError)) throw failure;
      error = failure.message;
    }
    await tx.query(
      `INSERT INTO pos_operations (tenant_id, outlet_id, op_id, device_code, staff_id, command, args, accepted, error, made_at)
       VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, $9)`,
      [scope.tenantId, scope.outletId, opId, ONLINE_DEVICE, command, JSON.stringify(args ?? null), !error, error, now.toISOString()],
    );
    if (error) return { result: { ok: false as const, error } };

    const saved = { ...next, currentStaffId: '', deviceCode: '', sequences: data.sequences, counterOrderId: null };
    await saveRecords(tx, session, data, saved);
    await tx.query(
      'UPDATE pos_devices SET sequences = $4 WHERE tenant_id = $1 AND outlet_id = $2 AND device_code = $3',
      [scope.tenantId, scope.outletId, ONLINE_DEVICE, JSON.stringify(next.sequences)],
    );
    const version = workspace.version + 1;
    await tx.query('UPDATE pos_workspaces SET version = $3 WHERE tenant_id = $1 AND outlet_id = $2', [scope.tenantId, scope.outletId, version]);
    return { result: { ok: true as const, value: value! }, key: workspace.key, version, data: saved };
  });
  if (outcome.key) remember(outcome.key, outcome.version!, outcome.data!);
  return outcome.result;
}
