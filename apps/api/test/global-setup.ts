import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startCluster } from '@hospos/db/local-cluster';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    ownerUrl: string;
    appUrl: string;
  }
}

export default async function setup({ provide }: TestProject) {
  const root = mkdtempSync(path.join(tmpdir(), 'hospos-api-'));
  const cluster = await startCluster({ root, database: 'hospos_api_test', throwaway: true });
  provide('ownerUrl', cluster.ownerUrl);
  provide('appUrl', cluster.appUrl);
  return cluster.stop;
}
