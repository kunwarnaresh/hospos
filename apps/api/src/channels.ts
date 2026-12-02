// Delivery apps (Swiggy, Zomato) sending orders in. The owner connects an app with
// its store id; HosPOS issues a token the app (or its integration partner) sends
// with every order. Only the token's digest is kept.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { receiveOnlineOrder } from '@hospos/domain';
import { z } from 'zod';
import { isUuid, withTenant, type Db } from './db';
import { ApiError } from './errors';
import { applyFromServer } from './pos/sync';
import { digest, type Session } from './sessions';

export const PROVIDERS = ['SWIGGY', 'ZOMATO'] as const;
type Provider = (typeof PROVIDERS)[number];

export const connectSchema = z.strictObject({
  provider: z.enum(PROVIDERS),
  storeId: z.string().trim().min(1, 'Enter the store id.').max(128),
});
export const disconnectSchema = z.strictObject({ provider: z.enum(PROVIDERS) });

// shortcut: one HosPOS order format for both apps; add a translator per app once their partner API docs are in hand.
export const orderSchema = z.strictObject({
  orderId: z.string().trim().min(1).max(128),
  items: z.array(z.strictObject({
    name: z.string().trim().min(1).max(160),
    quantity: z.number().int().min(1).max(100),
  })).min(1).max(100),
});

export interface Channel { id: string; provider: Provider; storeId: string; active: boolean; webhookPath: string }

const webhookPath = (tenantId: string, id: string) => `/api/channels/${tenantId}/${id}/orders`;

export async function listChannels(db: Db, session: Session): Promise<Channel[]> {
  const { rows } = await withTenant(db, session.tenantId, (tx) => tx.query(
    `SELECT id, provider_code, store_mapping_id, is_active FROM channel_integrations
      WHERE tenant_id = $1 AND outlet_id = $2 AND provider_code = ANY($3) AND deleted_at IS NULL ORDER BY provider_code`,
    [session.tenantId, session.outletId, PROVIDERS],
  ));
  return (rows as Array<{ id: string; provider_code: Provider; store_mapping_id: string; is_active: boolean }>).map((r) => ({
    id: r.id, provider: r.provider_code, storeId: r.store_mapping_id, active: r.is_active,
    webhookPath: webhookPath(session.tenantId, r.id),
  }));
}

/** Connects an app, or issues a new token for it. The token is returned only here. */
export async function connectChannel(db: Db, session: Session, input: z.infer<typeof connectSchema>) {
  const token = randomBytes(32).toString('base64url');
  const id = await withTenant(db, session.tenantId, async (tx) => {
    const found = await tx.query(
      `UPDATE channel_integrations SET store_mapping_id = $4, webhook_secret = $5, is_active = true
        WHERE tenant_id = $1 AND outlet_id = $2 AND provider_code = $3 AND channel_category = 'FOOD_DELIVERY_OUTBOUND'
          AND deleted_at IS NULL RETURNING id`,
      [session.tenantId, session.outletId, input.provider, input.storeId, digest(token)],
    );
    if (found.rows[0]) return (found.rows[0] as { id: string }).id;
    const made = await tx.query(
      `INSERT INTO channel_integrations (tenant_id, outlet_id, provider_code, channel_category, store_mapping_id, webhook_secret, is_active)
       VALUES ($1, $2, $3, 'FOOD_DELIVERY_OUTBOUND', $4, $5, true) RETURNING id`,
      [session.tenantId, session.outletId, input.provider, input.storeId, digest(token)],
    );
    return (made.rows[0] as { id: string }).id;
  }).catch((error: { code?: string }) => {
    if (error.code === '23505') throw new ApiError(409, 'Another outlet is already connected with this store id.');
    throw error;
  });
  return { id, token, webhookPath: webhookPath(session.tenantId, id) };
}

export async function disconnectChannel(db: Db, session: Session, input: z.infer<typeof disconnectSchema>) {
  await withTenant(db, session.tenantId, (tx) => tx.query(
    `UPDATE channel_integrations SET is_active = false
      WHERE tenant_id = $1 AND outlet_id = $2 AND provider_code = $3 AND deleted_at IS NULL`,
    [session.tenantId, session.outletId, input.provider],
  ));
}

const tokenMatches = (token: string, storedDigest: string) => {
  const given = Buffer.from(digest(token), 'hex');
  const stored = Buffer.from(storedDigest, 'hex');
  return given.length === stored.length && timingSafeEqual(given, stored);
};

/** Takes in one order. The same order id sent again changes nothing. */
export async function receiveChannelOrder(
  db: Db, tenantId: string, integrationId: string, authorization: string | undefined, body: unknown,
): Promise<{ orderId: string | null }> {
  const refused = new ApiError(401, 'The token is not valid.');
  const token = authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (!token || !isUuid(tenantId) || !isUuid(integrationId)) throw refused;
  const { rows } = await withTenant(db, tenantId, (tx) => tx.query(
    `SELECT outlet_id, provider_code, webhook_secret FROM channel_integrations
      WHERE id = $1 AND is_active AND deleted_at IS NULL AND provider_code = ANY($2)`,
    [integrationId, PROVIDERS],
  ));
  const channel = rows[0] as { outlet_id: string; provider_code: Provider; webhook_secret: string } | undefined;
  if (!channel || !tokenMatches(token, channel.webhook_secret)) throw refused;

  const order = orderSchema.parse(body);
  // A stable id per app order, so a delivery the app retries is not taken twice.
  const hex = createHash('sha256').update(`${integrationId}:${order.orderId}`).digest('hex');
  const opId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  const result = await applyFromServer(db, { tenantId, outletId: channel.outlet_id }, opId, 'receiveOnlineOrder', order,
    (ctx) => receiveOnlineOrder(ctx, { source: channel.provider_code, channelOrderRef: order.orderId, items: order.items }));
  if (!result.ok) throw new ApiError(422, result.error);
  return { orderId: result.value };
}
