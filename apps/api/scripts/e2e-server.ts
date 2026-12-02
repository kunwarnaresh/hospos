// For browser tests: a throwaway database and the API serving the built web app.
import { appendFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCluster, stopCluster } from '@hospos/db/local-cluster';
import pg from 'pg';
import { buildApp } from '../src/app';

export const E2E_DATABASE = path.join(tmpdir(), 'hospos-e2e-db');

// The browser tests read the emails from this file.
const mailbox = path.join(tmpdir(), 'hospos-e2e-mail.jsonl');
writeFileSync(mailbox, '');

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 4319);
stopCluster(E2E_DATABASE, { remove: true });
const cluster = await startCluster({ root: E2E_DATABASE, database: 'hospos_e2e', throwaway: true });
const db = new pg.Pool({ connectionString: cluster.appUrl, max: 10 });
// The database is stopped by the test run; losing the connection then is expected.
db.on('error', () => {});
const app = await buildApp(db, {
  production: false, trustProxy: false, webDir: path.join(here, '..', '..', 'web', 'dist'),
}, {
  send: async (email) => appendFileSync(mailbox, `${JSON.stringify(email)}\n`),
  appUrl: `http://127.0.0.1:${port}`,
}, { signup: 1000, login: 1000 });
await app.listen({ port, host: '127.0.0.1' });
console.log(`Test server on http://127.0.0.1:${port}`);
