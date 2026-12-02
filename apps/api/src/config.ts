import path from 'node:path';

export interface Config {
  /** A login that is a member of `hospos_app`. It must not own the tables. */
  databaseUrl: string;
  port: number;
  host: string;
  /** Marks cookies Secure, so they are only sent over HTTPS. */
  production: boolean;
  /** The built web app to serve, or null when something else serves it. */
  webDir: string | null;
  /** Set behind a reverse proxy, so rate limits see the visitor's address. */
  trustProxy: boolean;
  /** The public address of the web app, used in emailed links. */
  appUrl: string;
  /** Outgoing mail server; without it emails are printed instead of sent. */
  smtpUrl: string | null;
  mailFrom: string;
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = env.API_DATABASE_URL;
  if (!databaseUrl) throw new Error('Set API_DATABASE_URL (see .env.example).');
  const port = Number(env.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be a port number.');
  const production = env.NODE_ENV === 'production';
  if (production && !(env.APP_URL && env.SMTP_URL && env.MAIL_FROM)) {
    throw new Error('In production set APP_URL, SMTP_URL and MAIL_FROM (see .env.example).');
  }
  return {
    databaseUrl,
    port,
    host: env.HOST ?? '127.0.0.1',
    production,
    // Resolved against the working directory: static files need an absolute path.
    webDir: env.WEB_DIR ? path.resolve(env.WEB_DIR) : null,
    trustProxy: env.TRUST_PROXY === 'true',
    appUrl: (env.APP_URL ?? 'http://localhost:5173').replace(/\/+$/, ''),
    smtpUrl: env.SMTP_URL || null,
    mailFrom: env.MAIL_FROM ?? 'HosPOS <no-reply@localhost>',
  };
}
