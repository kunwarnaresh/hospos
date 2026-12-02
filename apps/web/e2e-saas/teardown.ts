import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Stops and deletes the throwaway database the test server started. */
export default function teardown() {
  const db = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'db', 'local-cluster.mjs');
  const script = `import { tmpdir } from 'node:os'; import path from 'node:path';
    import { stopCluster } from ${JSON.stringify(new URL(`file:///${db.replace(/\\/g, '/')}`).href)};
    stopCluster(path.join(tmpdir(), 'hospos-e2e-db'), { remove: true });`;
  execFileSync(process.execPath, ['--input-type=module', '-e', script], { stdio: 'inherit' });
}
