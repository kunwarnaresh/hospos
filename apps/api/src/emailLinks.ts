// Links sent by email: confirming an address and replacing a forgotten password.
// A link carries a random single-use token; the database keeps only its digest.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { isUuid, withTenant, type Db, type Tx } from './db';
import { ApiError } from './errors';
import type { SendMail } from './mailer';
import { hashPassword } from './passwords';
import { digest, type Session } from './sessions';
import { email, password } from './accounts';

export interface Mail {
  send: SendMail;
  /** Where links point. Fixed by configuration, never taken from the request. */
  appUrl: string;
}

type Purpose = 'VERIFY_EMAIL' | 'RESET_PASSWORD';

const RESEND_AFTER_SECONDS = 60;
const EXPIRED = 'This link has expired or was already used. Ask for a new one.';

// Emails hold no text typed at sign-up, so nobody can use them to send their own message to a stranger.
const LINKS: Record<Purpose, { page: string; hours: number; subject: string; ask: string }> = {
  VERIFY_EMAIL: {
    page: 'verify-email', hours: 48, subject: 'Confirm your email for HosPOS',
    ask: 'Open this link to confirm your email address:',
  },
  RESET_PASSWORD: {
    page: 'reset-password', hours: 1, subject: 'Reset your HosPOS password',
    ask: 'Open this link to choose a new password:',
  },
};

const token = z.string().min(1).max(200);
export const forgotSchema = z.strictObject({ businessId: z.string().trim().toLowerCase().min(1, 'Enter your business ID.').max(63), email });
export const resetSchema = z.strictObject({ token, password });
export const verifySchema = z.strictObject({ token });

const retire = (tx: Tx, userId: string, purpose: Purpose) => tx.query(
  'UPDATE auth_email_tokens SET used_at = now() WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL',
  [userId, purpose]);

/**
 * Makes a link and starts emailing it. Returns null if one went out less than a
 * minute ago. `sent` resolves false if the mail server did not take it.
 */
export async function issueLink(
  db: Db, mail: Mail, tenantId: string, userId: string, purpose: Purpose,
): Promise<{ sent: Promise<boolean> } | null> {
  const { page, hours, subject, ask } = LINKS[purpose];
  const secret = randomBytes(32).toString('base64url');
  const to = await withTenant(db, tenantId, async (tx) => {
    // Locking the user makes simultaneous requests take turns.
    const user = (await tx.query(
      `SELECT u.email, t.subdomain FROM users_and_staff u JOIN tenants t ON t.id = u.tenant_id
        WHERE u.id = $1 AND u.is_active AND u.deleted_at IS NULL FOR UPDATE OF u`, [userId]))
      .rows[0] as { email: string; subdomain: string } | undefined;
    if (!user) return null;
    const recent = await tx.query(
      `SELECT 1 FROM auth_email_tokens WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL
          AND created_at > now() - make_interval(secs => $3)`, [userId, purpose, RESEND_AFTER_SECONDS]);
    if (recent.rows.length) return null;
    // Only the newest link works.
    await retire(tx, userId, purpose);
    await tx.query(
      `INSERT INTO auth_email_tokens (tenant_id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))`,
      [tenantId, userId, purpose, digest(secret), hours]);
    return user;
  });
  if (!to) return null;

  // After the #, the token stays out of server logs and referrer headers.
  const link = `${mail.appUrl}/${page}#${tenantId}.${secret}`;
  const text = `Hello,\n\n${ask}\n${link}\n\nYour business ID is ${to.subdomain}. You need it with your email and password to log in.\n\n`
    + `The link works once and expires in ${hours} hour${hours === 1 ? '' : 's'}. If you did not ask for this, ignore this email.`;
  const sent = mail.send({ to: to.email, subject, text }).then(() => true, async (error: Error) => {
    console.error(`Could not send a ${purpose} email: ${error.message}`);
    // So that asking again is not refused as "just sent".
    await withTenant(db, tenantId, (tx) => tx.query(
      'UPDATE auth_email_tokens SET used_at = now() WHERE token_hash = $1', [digest(secret)])).catch(() => {});
    return false;
  });
  return { sent };
}

/** Marks a link used and returns whose it was. Each link works once. */
async function redeem(db: Db, link: string, purpose: Purpose, apply: (tx: Tx, userId: string) => Promise<void>): Promise<void> {
  const [tenantId, secret] = link.split('.');
  if (!isUuid(tenantId) || !secret) throw new ApiError(400, EXPIRED);
  await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `UPDATE auth_email_tokens t SET used_at = now() FROM users_and_staff u
        WHERE t.token_hash = $1 AND t.purpose = $2 AND t.used_at IS NULL AND t.expires_at > now()
          AND u.tenant_id = t.tenant_id AND u.id = t.user_id AND u.is_active AND u.deleted_at IS NULL
        RETURNING t.user_id`, [digest(secret), purpose]);
    const userId = (rows[0] as { user_id: string } | undefined)?.user_id;
    if (!userId) throw new ApiError(400, EXPIRED);
    await apply(tx, userId);
  });
}

export const verifyEmail = (db: Db, input: z.infer<typeof verifySchema>) =>
  redeem(db, input.token, 'VERIFY_EMAIL', async (tx, userId) => {
    await tx.query('UPDATE users_and_staff SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [userId]);
  });

export async function resetPassword(db: Db, input: z.infer<typeof resetSchema>): Promise<void> {
  // Hashed before the transaction so the slow work never holds a connection.
  const next = await hashPassword(input.password);
  await redeem(db, input.token, 'RESET_PASSWORD', async (tx, userId) => {
    // Opening the link also proves the address is theirs.
    await tx.query(
      'UPDATE users_and_staff SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1',
      [userId, next]);
    await tx.query('UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
  });
}

/** Always resolves the same way, so it does not reveal which accounts exist. */
export async function requestPasswordReset(db: Db, mail: Mail, input: z.infer<typeof forgotSchema>): Promise<void> {
  const resolved = await db.query('SELECT tenant_id FROM app.resolve_tenant($1)', [input.businessId]);
  const tenantId = (resolved.rows[0] as { tenant_id: string } | undefined)?.tenant_id;
  if (!tenantId) return;
  const user = await withTenant(db, tenantId, async (tx) => (await tx.query(
    'SELECT id FROM users_and_staff WHERE email = $1 AND is_active AND deleted_at IS NULL', [input.email]))
    .rows[0] as { id: string } | undefined);
  // Not waiting for the mail server, which would take longer only for real accounts.
  if (user) await issueLink(db, mail, tenantId, user.id, 'RESET_PASSWORD');
}

export async function resendVerification(db: Db, mail: Mail, session: Session): Promise<void> {
  const verified = await withTenant(db, session.tenantId, async (tx) => (await tx.query(
    'SELECT email_verified_at IS NOT NULL AS done FROM users_and_staff WHERE id = $1', [session.userId]))
    .rows[0] as { done: boolean });
  if (verified.done) return;
  const link = await issueLink(db, mail, session.tenantId, session.userId, 'VERIFY_EMAIL');
  if (!link) throw new ApiError(429, 'A link was sent less than a minute ago. Check your inbox and spam folder.');
  if (!(await link.sent)) throw new ApiError(502, 'The email could not be sent. Try again in a moment.');
}
