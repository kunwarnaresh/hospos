// Test cases for `npm run db:migrate`, run as a person would run it.
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrate.mjs');
const folder = mkdtempSync(path.join(tmpdir(), 'hospos-cli-'));
const ownerUrl = inject('ownerUrl');
const urlFor = (database) => ownerUrl.replace(/hospos_test$/, database);

/** Runs the script with only the settings given, ignoring any real .env file. */
const run = (env = {}) => new Promise((resolve) => {
  const clean = { ...process.env, ENV_FILE: path.join(folder, 'missing.env'), ...env };
  if (!('DATABASE_URL' in env)) delete clean.DATABASE_URL;
  execFile(process.execPath, [SCRIPT], { env: clean }, (error, stdout, stderr) =>
    resolve({ code: error ? error.code : 0, output: `${stdout}${stderr}` }));
});

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: urlFor('postgres') });
  await admin.connect();
  await admin.query('CREATE DATABASE hospos_cli');
  await admin.query('CREATE DATABASE hospos_cli_env');
  await admin.end();
});
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('database migration command', () => {
  it('TC-DB-01 explains that DATABASE_URL is missing', async () => {
    const result = await run();
    expect(result.code).toBe(1);
    expect(result.output).toContain('Set DATABASE_URL');
  });

  it('TC-DB-02 sets up an empty database, then reports it is up to date', async () => {
    const first = await run({ DATABASE_URL: urlFor('hospos_cli') });
    expect(first).toMatchObject({ code: 0 });
    expect(first.output).toContain('Done: 9 migration(s).');
    const second = await run({ DATABASE_URL: urlFor('hospos_cli') });
    expect(second.output).toContain('Already up to date.');
  });

  it('TC-DB-03 reads DATABASE_URL from the .env file', async () => {
    const envFile = path.join(folder, '.env');
    writeFileSync(envFile, `DATABASE_URL=${urlFor('hospos_cli_env')}\n`);
    const result = await run({ ENV_FILE: envFile });
    expect(result.output).toContain('Done: 9 migration(s).');
    expect(result.code).toBe(0);
  });

  it('TC-DB-04 fails clearly when the server cannot be reached', async () => {
    const result = await run({ DATABASE_URL: 'postgres://postgres:x@127.0.0.1:1/none' });
    expect(result.code).toBe(1);
    expect(result.output).toContain('ECONNREFUSED');
  });
});
