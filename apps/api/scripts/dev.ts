// `npm run dev`: a private database, the API and the web app, with one command.
// The database lives in .pgdata/ and keeps its data between runs.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCluster } from '@hospos/db/local-cluster';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const apiPort = process.env.API_PORT ?? '4000';
const webPort = process.env.WEB_PORT ?? '5173';

// For SMTP_URL and MAIL_FROM; the database and ports below are always set here.
if (existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));

console.log('Starting the local database…');
const cluster = await startCluster({ root: path.join(root, '.pgdata'), database: 'hospos' });
if (cluster.applied.length) console.log(`Applied ${cluster.applied.length} database migration(s).`);

const bin = (name: string) => path.join(root, 'node_modules', ...name.split('/'));
const run = (script: string, args: string[], cwd: string, env: Record<string, string> = {}) =>
  spawn(process.execPath, [script, ...args], { cwd, stdio: 'inherit', env: { ...process.env, ...env } });

const children: ChildProcess[] = [
  run(bin('tsx/dist/cli.mjs'), ['watch', 'src/server.ts'], path.join(root, 'apps', 'api'),
    {
    API_DATABASE_URL: cluster.appUrl, PORT: apiPort, HOST: '127.0.0.1', NODE_ENV: 'development',
    APP_URL: process.env.APP_URL ?? `http://localhost:${webPort}`,
  }),
  run(bin('vite/bin/vite.js'), ['--port', webPort, '--strictPort'], path.join(root, 'apps', 'web'), { API_PORT: apiPort }),
];

let stopping = false;
function stop(code: number) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  cluster.stop();
  process.exit(code);
}
for (const child of children) child.on('exit', (code) => stop(code ?? 1));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
