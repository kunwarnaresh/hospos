import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { DATA_VERSION, isActiveStaff } from '@hospos/domain';
import { hashPin } from '@hospos/shared';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { z, ZodError } from 'zod';
import { accountDetails, changePassword, login, loginSchema, passwordSchema, signup, signupSchema, type SignedIn } from './accounts';
import { connectChannel, connectSchema, disconnectChannel, disconnectSchema, listChannels, receiveChannelOrder } from './channels';
import type { Config } from './config';
import { withTenant, type Db } from './db';
import {
  forgotSchema, issueLink, requestPasswordReset, resendVerification, resetPassword, resetSchema, verifyEmail, verifySchema,
  type Mail,
} from './emailLinks';
import { ApiError, signedOut } from './errors';
import { readData, sync, viewFor } from './pos/sync';
import { findSession, revokeSession, SESSION_COOKIE, SESSION_DAYS, type Session } from './sessions';

const syncSchema = z.strictObject({
  version: z.number().int().min(0),
  operations: z.array(z.strictObject({
    id: z.guid(),
    command: z.string().max(60),
    args: z.unknown(),
    generatedIds: z.array(z.guid()).max(500),
    createdAt: z.iso.datetime({ offset: true }),
  })).max(200),
});
const actingSchema = z.strictObject({ staffId: z.guid(), pin: z.string().regex(/^\d{4,6}$/) });

const PIN_ATTEMPTS = 5;
// Each further lockout lasts twice as long, so a 4-digit PIN cannot be worked through.
const PIN_LOCKOUT_MS = 30_000;
const MAX_LOCKOUT_MS = 3_600_000;

const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
    + "connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
};

export interface Limits {
  /** Sign-up and sign-in requests allowed per address each minute. */
  signup: number;
  login: number;
}

export async function buildApp(
  db: Db, config: Pick<Config, 'production' | 'webDir' | 'trustProxy'>, mail: Mail, limits: Limits = { signup: 10, login: 20 },
) {
  const app = Fastify({ logger: config.production, trustProxy: config.trustProxy, bodyLimit: 2 * 1024 * 1024 });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  // Browsers send cookies automatically, so changes must come from our own pages.
  app.addHook('onRequest', async (request) => {
    if (request.method === 'GET' || request.method === 'HEAD') return;
    if (!request.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'Send JSON.');
    const origin = request.headers.origin;
    // URL.parse, not new URL: sandboxed pages send "null", which must be refused, not crash.
    if (origin && URL.parse(origin)?.host !== request.headers.host) throw new ApiError(403, 'This request came from another site.');
  });

  app.addHook('onSend', async (request, reply) => {
    reply.headers(SECURITY_HEADERS);
    if (config.production) reply.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    if (request.url.startsWith('/api/')) reply.header('cache-control', 'no-store');
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    if (error instanceof ApiError) return reply.status(error.status).send({ error: error.message });
    if (error instanceof ZodError) return reply.status(400).send({ error: error.issues[0]?.message ?? 'Check the information entered.' });
    if (error.statusCode === 429) return reply.status(429).send({ error: 'Too many attempts. Wait a minute and try again.' });
    if (error.statusCode && error.statusCode < 500) return reply.status(error.statusCode).send({ error: 'The request was not valid.' });
    request.log.error(error);
    console.error(error);
    return reply.status(500).send({ error: 'Something went wrong on the server. Try again.' });
  });

  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: config.production };
  const setSession = (reply: FastifyReply, value: string) =>
    reply.setCookie(SESSION_COOKIE, value, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400 });

  const require = async (request: FastifyRequest): Promise<Session> => {
    const session = await findSession(db, request.cookies[SESSION_COOKIE]);
    if (!session) throw signedOut();
    return session;
  };
  const signedIn = async (reply: FastifyReply, result: SignedIn) => {
    setSession(reply, result.cookie);
    return accountDetails(db, { ...result.session, id: '' });
  };
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });

  app.post('/api/auth/signup', limit(limits.signup), async (request, reply) => {
    const result = await signup(db, signupSchema.parse(request.body));
    // The account exists either way: the link can be sent again from the Account page.
    await issueLink(db, mail, result.session.tenantId, result.session.userId, 'VERIFY_EMAIL')
      .catch((error: Error) => console.error(`Could not create a verification link: ${error.message}`));
    return signedIn(reply, result);
  });

  app.post('/api/auth/login', limit(limits.login), async (request, reply) =>
    signedIn(reply, await login(db, loginSchema.parse(request.body))));

  app.post('/api/auth/logout', async (request, reply) => {
    const session = await findSession(db, request.cookies[SESSION_COOKIE]);
    if (session) await revokeSession(db, session);
    reply.clearCookie(SESSION_COOKIE, cookieOptions);
    return { ok: true };
  });

  app.get('/api/account', async (request) => accountDetails(db, await require(request)));

  app.post('/api/account/password', limit(limits.login), async (request) => {
    await changePassword(db, await require(request), passwordSchema.parse(request.body));
    return { ok: true };
  });

  app.post('/api/auth/forgot-password', limit(limits.login), async (request) => {
    await requestPasswordReset(db, mail, forgotSchema.parse(request.body));
    return { ok: true };
  });

  app.post('/api/auth/reset-password', limit(limits.login), async (request) => {
    await resetPassword(db, resetSchema.parse(request.body));
    return { ok: true };
  });

  app.post('/api/auth/verify-email', limit(limits.login), async (request) => {
    await verifyEmail(db, verifySchema.parse(request.body));
    return { ok: true };
  });

  app.post('/api/account/send-verification', limit(limits.login), async (request) => {
    await resendVerification(db, mail, await require(request));
    return { ok: true };
  });

  app.post('/api/pos/sync', async (request) => {
    const session = await require(request);
    const body = syncSchema.parse(request.body);
    return sync(db, session, body.version, body.operations.map((op) => ({ ...op, args: op.args })));
  });

  // Wrong PINs per staff member, so a terminal cannot be used to guess them.
  const pinFailures = new Map<string, { count: number; until: number; lockouts: number }>();

  app.post('/api/pos/acting', limit(30), async (request) => {
    const session = await require(request);
    const { staffId, pin } = actingSchema.parse(request.body);
    const key = `${session.tenantId}:${staffId}`;
    const failed = pinFailures.get(key) ?? { count: 0, until: 0, lockouts: 0 };
    if (Date.now() < failed.until) {
      throw new ApiError(429, `Too many wrong PINs. Wait ${Math.ceil((failed.until - Date.now()) / 1000)} seconds.`);
    }
    const { data, device, version } = await readData(db, session);
    const staff = data.staff[staffId];
    if (!staff?.pinHash || !staff.pinSalt || !isActiveStaff(staff) || hashPin(pin, staff.pinSalt) !== staff.pinHash) {
      const count = failed.count + 1;
      pinFailures.set(key, count >= PIN_ATTEMPTS
        ? { count: 0, until: Date.now() + Math.min(MAX_LOCKOUT_MS, PIN_LOCKOUT_MS * 2 ** failed.lockouts), lockouts: failed.lockouts + 1 }
        : { ...failed, count });
      throw new ApiError(403, 'Wrong PIN.');
    }
    pinFailures.delete(key);
    await withTenant(db, session.tenantId, (tx) =>
      tx.query('UPDATE auth_sessions SET acting_staff_id = $2 WHERE id = $1', [session.id, staffId]));
    return { version, data: viewFor(data, { ...session, actingStaffId: staffId }, device) };
  });

  app.post('/api/pos/lock', async (request) => {
    const session = await require(request);
    await withTenant(db, session.tenantId, (tx) =>
      tx.query('UPDATE auth_sessions SET acting_staff_id = NULL WHERE id = $1', [session.id]));
    return { ok: true };
  });

  const requireOwner = async (request: FastifyRequest) => {
    const session = await require(request);
    const read = await readData(db, session);
    const acting = session.actingStaffId ? read.data.staff[session.actingStaffId] : undefined;
    if (acting?.role !== 'OWNER' || !isActiveStaff(acting)) throw new ApiError(403, 'Only an owner can do this.');
    return { session, acting, ...read };
  };

  app.get('/api/channels', async (request) => listChannels(db, (await requireOwner(request)).session));

  app.post('/api/channels/connect', limit(limits.login), async (request) =>
    connectChannel(db, (await requireOwner(request)).session, connectSchema.parse(request.body)));

  app.post('/api/channels/disconnect', async (request) => {
    await disconnectChannel(db, (await requireOwner(request)).session, disconnectSchema.parse(request.body));
    return { ok: true };
  });

  // Called by the delivery app, not a browser: the token in the header is the only sign-in.
  app.post<{ Params: { tenantId: string; integrationId: string } }>(
    '/api/channels/:tenantId/:integrationId/orders', limit(120), async (request) =>
      receiveChannelOrder(db, request.params.tenantId, request.params.integrationId, request.headers.authorization, request.body));

  app.get('/api/pos/backup', async (request) => {
    const { session, acting, data, device } = await requireOwner(request);
    return {
      app: 'hospos', version: DATA_VERSION, outbox: [],
      data: { ...data, currentStaffId: acting.id, deviceCode: session.deviceCode, sequences: device.sequences, counterOrderId: device.counterOrderId },
    };
  });

  if (config.webDir) {
    await app.register(fastifyStatic, { root: config.webDir });
    app.setNotFoundHandler((request, reply) => {
      // Any page address gets the app, which then shows the right screen.
      if (request.method === 'GET' && !request.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.status(404).send({ error: 'Not found.' });
    });
  }
  return app;
}
