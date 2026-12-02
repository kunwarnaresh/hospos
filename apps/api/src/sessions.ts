// A session is a random token in an HttpOnly cookie. The database keeps only its
// digest, so signing out or changing the password ends it at once.
import { createHash, randomBytes } from 'node:crypto';
import { isUuid, withTenant, type Db, type Tx } from './db';

export const SESSION_COOKIE = 'hospos_session';
export const SESSION_DAYS = 30;

export interface Session {
  id: string;
  tenantId: string;
  outletId: string;
  userId: string;
  deviceCode: string;
  /** The staff member using the terminal; null while it is locked. */
  actingStaffId: string | null;
}

export const digest = (token: string) => createHash('sha256').update(token).digest('hex');

/** Creates a session and returns the cookie value. */
export async function createSession(
  tx: Tx, session: Omit<Session, 'id'>,
): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await tx.query(
    `INSERT INTO auth_sessions (tenant_id, outlet_id, user_id, token_hash, device_code, acting_staff_id, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(days => $7))`,
    [session.tenantId, session.outletId, session.userId, digest(token), session.deviceCode, session.actingStaffId, SESSION_DAYS],
  );
  // The tenant travels with the token so the lookup can run under row-level security.
  return `${session.tenantId}.${token}`;
}

export async function findSession(db: Db, cookie: string | undefined): Promise<Session | null> {
  const [tenantId, token] = (cookie ?? '').split('.');
  if (!isUuid(tenantId) || !token) return null;
  return withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `SELECT s.id, s.outlet_id, s.user_id, s.device_code, s.acting_staff_id
         FROM auth_sessions s
         JOIN users_and_staff u ON u.tenant_id = s.tenant_id AND u.id = s.user_id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
          AND u.is_active AND u.deleted_at IS NULL`,
      [digest(token)],
    );
    const row = rows[0] as Record<string, string | null> | undefined;
    return row ? {
      id: row.id!, tenantId, outletId: row.outlet_id!, userId: row.user_id!,
      deviceCode: row.device_code!, actingStaffId: row.acting_staff_id ?? null,
    } : null;
  });
}

export const revokeSession = (db: Db, session: Session) => withTenant(db, session.tenantId, async (tx) => {
  await tx.query('UPDATE auth_sessions SET revoked_at = now() WHERE id = $1', [session.id]);
});
