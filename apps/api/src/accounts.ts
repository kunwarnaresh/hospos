// Creating a business account and signing in to it.
import { randomInt, randomUUID } from 'node:crypto';
import { createStarterData } from '@hospos/domain';
import { hashPin, type Outlet } from '@hospos/shared';
import { z } from 'zod';
import { withTenant, type Db, type Tx } from './db';
import { ApiError } from './errors';
import { hashPassword, verifyNothing, verifyPassword } from './passwords';
import { saveRecords, emptyShared } from './pos/records';
import { createSession, type Session } from './sessions';

export const email = z.string().trim().toLowerCase().max(254).regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter a valid email address.');
export const password = z.string().min(10, 'Use a password of at least 10 characters.').max(200);
const required = (label: string, max: number) =>
  z.string().trim().min(1, `Enter the ${label}.`).max(max, `The ${label} is too long.`);

export const signupSchema = z.strictObject({
  businessName: required('restaurant name', 160),
  ownerName: required('your name', 160),
  email,
  password,
  pin: z.string().regex(/^\d{4,6}$/, 'The PIN is 4 to 6 digits.'),
  phone: z.string().trim().regex(/^\+?[0-9 -]{5,20}$/, 'Enter a valid phone number.'),
  addressLine1: required('address', 200),
  city: required('city', 80),
  state: required('state', 80),
  pincode: z.string().trim().regex(/^[0-9]{6}$/, 'The PIN code is 6 digits.'),
  gstin: z.string().trim().toUpperCase().regex(/^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/, 'The GSTIN is not in the right format.'),
  sampleMenu: z.boolean(),
  deviceKey: z.guid(),
});

export const loginSchema = z.strictObject({
  businessId: z.string().trim().toLowerCase().min(1, 'Enter your business ID.').max(63),
  email,
  password: z.string().min(1, 'Enter your password.').max(200),
  deviceKey: z.guid(),
});

export const passwordSchema = z.strictObject({ current: z.string().min(1).max(200), next: password });

const WRONG = 'The business ID, email or password is wrong.';
const MAX_DEVICES = 99;

export function businessSlug(name: string): string {
  const slug = name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '');
  return slug || 'restaurant';
}

/** The terminal's code, creating one the first time this browser signs in. */
async function deviceFor(tx: Tx, tenantId: string, outletId: string, deviceKey: string): Promise<string> {
  await tx.query('SELECT 1 FROM pos_workspaces WHERE tenant_id = $1 AND outlet_id = $2 FOR UPDATE', [tenantId, outletId]);
  const known = await tx.query(
    'SELECT device_code FROM pos_devices WHERE tenant_id = $1 AND outlet_id = $2 AND device_key = $3',
    [tenantId, outletId, deviceKey],
  );
  if (known.rows[0]) return (known.rows[0] as { device_code: string }).device_code;
  const count = await tx.query('SELECT count(*)::int AS n FROM pos_devices WHERE tenant_id = $1 AND outlet_id = $2', [tenantId, outletId]);
  const next = (count.rows[0] as { n: number }).n + 1;
  if (next > MAX_DEVICES) throw new ApiError(409, 'This account has reached its limit of terminals. Contact support.');
  const code = `T${next}`;
  await tx.query('INSERT INTO pos_devices (tenant_id, outlet_id, device_code, device_key) VALUES ($1, $2, $3, $4)',
    [tenantId, outletId, code, deviceKey]);
  return code;
}

export interface SignedIn { cookie: string; session: Omit<Session, 'id'> }

async function createBusiness(db: Db, input: z.infer<typeof signupSchema>, passwordHash: string, subdomain: string): Promise<SignedIn> {
  const tenantId = randomUUID();
  const outletId = randomUUID();
  const ownerId = randomUUID();
  return withTenant(db, tenantId, async (tx) => {
    await tx.query(
      `INSERT INTO tenants (id, business_name, legal_entity_name, subdomain, billing_email)
       VALUES ($1, $2, $2, $3, $4)`,
      [tenantId, input.businessName, subdomain, input.email],
    );
    const taxScheme = input.gstin ? 'REGULAR_GST' : 'NONE';
    await tx.query(
      `INSERT INTO outlets (id, tenant_id, outlet_name, outlet_code, address_line1, city, state, pincode, gstin, phone, tax_scheme)
       VALUES ($1, $2, $3, 'MAIN', $4, $5, $6, $7, $8, $9, $10)`,
      [outletId, tenantId, input.businessName, input.addressLine1, input.city, input.state, input.pincode,
        input.gstin || null, input.phone, taxScheme],
    );
    await tx.query(
      `INSERT INTO users_and_staff (id, tenant_id, outlet_id, full_name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5, $6, 'OWNER')`,
      [ownerId, tenantId, outletId, input.ownerName, input.email, passwordHash],
    );
    await tx.query('INSERT INTO pos_workspaces (tenant_id, outlet_id) VALUES ($1, $2)', [tenantId, outletId]);

    const outlet: Outlet = {
      id: outletId, tenantId, outletName: input.businessName, outletCode: 'MAIN', addressLine1: input.addressLine1,
      city: input.city, state: input.state, pincode: input.pincode, gstin: input.gstin, fssaiNumber: '',
      phone: input.phone, taxScheme, currency: 'INR', timezone: 'Asia/Kolkata', upiVpa: '', serviceChargeBps: 0,
      isDemo: false,
    };
    const pinSalt = randomUUID();
    const owner = { id: ownerId, fullName: input.ownerName, role: 'OWNER' as const, pinSalt, pinHash: hashPin(input.pin, pinSalt) };
    const data = createStarterData({ outlet, owner, sampleMenu: input.sampleMenu });
    await saveRecords(tx, { tenantId, outletId }, emptyShared(), data);

    const deviceCode = await deviceFor(tx, tenantId, outletId, input.deviceKey);
    const session = { tenantId, outletId, userId: ownerId, deviceCode, actingStaffId: ownerId };
    return { cookie: await createSession(tx, session), session };
  });
}

export async function signup(db: Db, input: z.infer<typeof signupSchema>): Promise<SignedIn & { businessId: string }> {
  const passwordHash = await hashPassword(input.password);
  const base = businessSlug(input.businessName);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const businessId = attempt === 0 ? base : `${base}-${randomInt(1000, 10_000)}`;
    try {
      return { ...(await createBusiness(db, input, passwordHash, businessId)), businessId };
    } catch (error) {
      const taken = (error as { constraint?: string }).constraint === 'tenants_subdomain_key';
      if (!taken) throw error;
    }
  }
  throw new ApiError(409, 'Could not create a business ID from that name. Try a slightly different name.');
}

export async function login(db: Db, input: z.infer<typeof loginSchema>): Promise<SignedIn> {
  const resolved = await db.query('SELECT tenant_id FROM app.resolve_tenant($1)', [input.businessId]);
  const tenantId = (resolved.rows[0] as { tenant_id: string } | undefined)?.tenant_id;
  if (!tenantId) {
    await verifyNothing(input.password);
    throw new ApiError(401, WRONG);
  }
  const user = await withTenant(db, tenantId, async (tx) => {
    const { rows } = await tx.query(
      `SELECT u.id, u.password_hash, o.id AS outlet_id FROM users_and_staff u
         JOIN outlets o ON o.tenant_id = u.tenant_id AND o.deleted_at IS NULL
        WHERE u.email = $1 AND u.is_active AND u.deleted_at IS NULL
        ORDER BY o.created_at LIMIT 1`,
      [input.email],
    );
    return rows[0] as { id: string; password_hash: string; outlet_id: string } | undefined;
  });
  // Checked outside the transaction so a slow hash never holds a connection.
  const valid = user ? await verifyPassword(input.password, user.password_hash) : await verifyNothing(input.password);
  if (!user || !valid) throw new ApiError(401, WRONG);
  return withTenant(db, tenantId, async (tx) => {
    const deviceCode = await deviceFor(tx, tenantId, user.outlet_id, input.deviceKey);
    const session = { tenantId, outletId: user.outlet_id, userId: user.id, deviceCode, actingStaffId: user.id };
    return { cookie: await createSession(tx, session), session };
  });
}

export async function changePassword(db: Db, session: Session, input: z.infer<typeof passwordSchema>): Promise<void> {
  const stored = await withTenant(db, session.tenantId, async (tx) =>
    (await tx.query('SELECT password_hash FROM users_and_staff WHERE id = $1', [session.userId])).rows[0] as { password_hash: string });
  if (!(await verifyPassword(input.current, stored.password_hash))) throw new ApiError(400, 'Your current password is wrong.');
  const next = await hashPassword(input.next);
  await withTenant(db, session.tenantId, async (tx) => {
    await tx.query('UPDATE users_and_staff SET password_hash = $2 WHERE id = $1', [session.userId, next]);
    // Every other signed-in browser is signed out.
    await tx.query('UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL',
      [session.userId, session.id]);
    await tx.query(
      "UPDATE auth_email_tokens SET used_at = now() WHERE user_id = $1 AND purpose = 'RESET_PASSWORD' AND used_at IS NULL",
      [session.userId]);
  });
}

export async function accountDetails(db: Db, session: Session) {
  return withTenant(db, session.tenantId, async (tx) => {
    const business = (await tx.query(
      `SELECT business_name, subdomain, billing_email, subscription_plan, subscription_status, trial_ends_at
         FROM tenants WHERE id = $1`, [session.tenantId])).rows[0] as Record<string, string>;
    // The restaurant may have been renamed from the admin screens.
    const renamed = (await tx.query(
      `SELECT data->>'outletName' AS name FROM pos_records
        WHERE tenant_id = $1 AND outlet_id = $2 AND collection = 'outlet'`,
      [session.tenantId, session.outletId])).rows[0] as { name: string | null } | undefined;
    const user = (await tx.query('SELECT full_name, email, email_verified_at FROM users_and_staff WHERE id = $1', [session.userId]))
      .rows[0] as Record<string, string>;
    const devices = (await tx.query(
      'SELECT device_code, created_at FROM pos_devices WHERE tenant_id = $1 AND outlet_id = $2 ORDER BY created_at',
      [session.tenantId, session.outletId])).rows as Array<{ device_code: string; created_at: Date }>;
    return {
      tenantId: session.tenantId,
      business: {
        name: renamed?.name ?? business.business_name!, businessId: business.subdomain!, billingEmail: business.billing_email!,
        plan: business.subscription_plan!, status: business.subscription_status!,
        trialEndsAt: new Date(business.trial_ends_at!).toISOString(),
      },
      user: { name: user.full_name!, email: user.email!, emailVerified: Boolean(user.email_verified_at) },
      deviceCode: session.deviceCode,
      devices: devices.map((d) => ({ code: d.device_code, since: d.created_at.toISOString() })),
    };
  });
}
