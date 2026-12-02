// A throwaway PostgreSQL cluster with all migrations applied, and the same kind
// of non-superuser login the API uses.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startCluster } from '../local-cluster.mjs';
import { migrate } from '../migrate.mjs';

export default async function setup({ provide }) {
  const root = mkdtempSync(path.join(tmpdir(), 'hospos-pg-'));
  const cluster = await startCluster({ root, database: 'hospos_test', throwaway: true });
  if ((await migrate(cluster.ownerUrl)).length !== 0) {
    cluster.stop();
    throw new Error('migrations are not idempotent');
  }
  provide('ownerUrl', cluster.ownerUrl);
  provide('appUrl', cluster.appUrl);
  return cluster.stop;
}
