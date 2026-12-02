// Starts a private PostgreSQL server from the installed binaries, for tests and
// local development. It never touches an existing server or database.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import pg from 'pg';
import { migrate } from './migrate.mjs';

function findBinDir() {
  const exe = process.platform === 'win32' ? '.exe' : '';
  const candidates = [process.env.PG_BIN];
  for (const root of ['C:/Program Files/PostgreSQL', '/usr/lib/postgresql', '/opt/homebrew/opt']) {
    if (existsSync(root)) {
      for (const name of readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
        candidates.push(path.join(root, name, 'bin'));
      }
    }
  }
  const found = candidates.find((dir) => dir && existsSync(path.join(dir, `initdb${exe}`)));
  if (found) return found;
  try {
    execFileSync(`initdb${exe}`, ['--version'], { stdio: 'ignore' });
    return '';
  } catch {
    throw new Error('PostgreSQL 15+ binaries not found. Set PG_BIN to the bin directory.');
  }
}

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

/** Stops a cluster left running under `root`, and optionally deletes it. */
export function stopCluster(root, { remove = false } = {}) {
  const bin = findBinDir();
  const data = path.join(root, 'data');
  if (existsSync(path.join(data, 'postmaster.pid'))) {
    try {
      execFileSync(bin ? path.join(bin, 'pg_ctl') : 'pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
    } catch {
      // Already stopped.
    }
  }
  if (remove) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/**
 * Creates (or reopens) a cluster under `root`, migrates the database and makes
 * the limited login role the API uses. Returns both connection strings and `stop`.
 */
export async function startCluster({ root, database, throwaway = false }) {
  const bin = findBinDir();
  const tool = (name) => (bin ? path.join(bin, name) : name);
  const data = path.join(root, 'data');
  const secretsFile = path.join(root, 'secrets.json');
  mkdirSync(root, { recursive: true });
  const fresh = !existsSync(path.join(data, 'PG_VERSION'));
  const secrets = fresh
    ? { owner: randomBytes(18).toString('hex'), app: randomBytes(18).toString('hex') }
    : JSON.parse(readFileSync(secretsFile, 'utf8'));

  if (fresh) {
    const passwordFile = path.join(root, 'pw');
    writeFileSync(passwordFile, secrets.owner);
    try {
      execFileSync(tool('initdb'), ['-D', data, '-U', 'postgres', '--auth=scram-sha-256',
        `--pwfile=${passwordFile}`, '-E', 'UTF8', '--locale=C'], { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (error) {
      if (throwaway) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      throw new Error(`initdb failed: ${String(error.stderr ?? '').trim() || error.message}`, { cause: error });
    }
    rmSync(passwordFile);
    writeFileSync(secretsFile, JSON.stringify(secrets));
  }

  const running = () => {
    try {
      execFileSync(tool('pg_ctl'), ['-D', data, 'status'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  // A server left running by an interrupted session is stopped and started afresh.
  if (!fresh && running()) execFileSync(tool('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });

  const port = await freePort();
  const options = `-p ${port} -c listen_addresses=127.0.0.1 -c max_connections=100`
    + (throwaway ? ' -c fsync=off' : '')
    + (process.platform === 'win32' ? '' : ` -k ${root}`);
  execFileSync(tool('pg_ctl'), ['-D', data, '-l', path.join(root, 'server.log'), '-o', options, '-w', 'start'],
    { stdio: 'ignore' });

  const stop = () => {
    execFileSync(tool('pg_ctl'), ['-D', data, '-m', throwaway ? 'immediate' : 'fast', '-w', 'stop'], { stdio: 'ignore' });
    if (throwaway) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };

  try {
    const adminUrl = `postgres://postgres:${secrets.owner}@127.0.0.1:${port}/postgres`;
    const admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE ${database}`);
    await admin.end();

    const ownerUrl = adminUrl.replace(/postgres$/, database);
    const applied = await migrate(ownerUrl);

    const owner = new pg.Client({ connectionString: ownerUrl });
    await owner.connect();
    const role = await owner.query("SELECT 1 FROM pg_roles WHERE rolname = 'hospos_api'");
    if (role.rowCount === 0) await owner.query(`CREATE ROLE hospos_api LOGIN PASSWORD '${secrets.app}' IN ROLE hospos_app`);
    await owner.end();

    const appUrl = `postgres://hospos_api:${secrets.app}@127.0.0.1:${port}/${database}`;
    return { ownerUrl, appUrl, applied, stop };
  } catch (error) {
    stop();
    throw error;
  }
}
