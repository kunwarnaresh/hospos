// Applies db/migrations/*.sql in order, each in its own transaction.
// Applied files are checksummed; editing one after release is an error.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const LOCK_KEY = 727_401; // arbitrary, serialises concurrent migrators

export async function migrate(connectionString, log = () => {}) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  const applied = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
      filename text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const known = new Map(
      (await client.query('SELECT filename, checksum FROM public.schema_migrations')).rows
        .map((r) => [r.filename, r.checksum]),
    );
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const sql = (await readFile(path.join(MIGRATIONS_DIR, file), 'utf8')).replace(/\r\n/g, '\n');
      const checksum = createHash('sha256').update(sql).digest('hex');
      if (known.has(file)) {
        if (known.get(file) !== checksum) throw new Error(`${file} changed after it was applied`);
        continue;
      }
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO public.schema_migrations (filename, checksum) VALUES ($1, $2)', [file, checksum]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        const at = error.position ? ` (near line ${sql.slice(0, Number(error.position)).split('\n').length})` : '';
        throw new Error(`${file}${at}: ${error.message}`, { cause: error });
      }
      applied.push(file);
      log(`applied ${file}`);
    }
  } finally {
    await client.end();
  }
  return applied;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Variables already set in the shell win over the file.
  const envFile = process.env.ENV_FILE ?? path.join(MIGRATIONS_DIR, '..', '..', '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Set DATABASE_URL (see .env.example).');
    process.exit(1);
  }
  migrate(url, console.log)
    .then((files) => console.log(files.length ? `Done: ${files.length} migration(s).` : 'Already up to date.'))
    .catch((error) => {
      console.error(error.message);
      process.exit(1);
    });
}
