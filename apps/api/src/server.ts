import pg from 'pg';
import { buildApp } from './app';
import { configFromEnv } from './config';
import { createMailer } from './mailer';

const config = configFromEnv();
const db = new pg.Pool({ connectionString: config.databaseUrl, max: 20 });
db.on('error', (error) => console.error('Database connection error', error.message));

// A superuser ignores row-level security, which would expose every restaurant to every other.
const { rows } = await db.query(
  'SELECT rolsuper OR rolbypassrls AS unsafe FROM pg_roles WHERE rolname = current_user');
if ((rows[0] as { unsafe: boolean }).unsafe) {
  console.error('API_DATABASE_URL must not use a superuser or a role that bypasses row-level security.');
  process.exit(1);
}

if (!config.smtpUrl) console.warn('SMTP_URL is not set: emails are printed here instead of being sent.');
const app = await buildApp(db, config, { send: createMailer(config.smtpUrl, config.mailFrom), appUrl: config.appUrl });
await app.listen({ port: config.port, host: config.host });
console.log(`HosPOS API listening on http://${config.host}:${config.port}`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => db.end()).then(() => process.exit(0));
  });
}
