import { createStore, del, get, promisifyRequest } from 'idb-keyval';
import type { StateStorage } from 'zustand/middleware';
import { uuid } from '@/lib/uuid';

/** Records which open tab loaded each set of saved data most recently. */
const writerKey = (key: string) => `writer:${key}`;

interface Handlers {
  onWriteError: (error: unknown) => void;
  /** Another tab has loaded the data since this one, so this one may no longer save. */
  onSuperseded: () => void;
}

function memoryStorage(): StateStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

/**
 * IndexedDB in the browser; in-memory where IndexedDB does not exist (tests).
 *
 * The tab lock keeps a second tab from loading, but browsers offer it only on
 * HTTPS and localhost. As a second guard, loading claims the data and every
 * write checks the claim in the same transaction, so a stale tab cannot
 * overwrite newer orders.
 */
export function offlineStorage({ onWriteError, onSuperseded }: Handlers): StateStorage {
  if (typeof indexedDB === 'undefined') return memoryStorage();
  const store = createStore('hospos', 'state');
  const me = uuid();
  return {
    getItem: (key) => store('readwrite', async (s) => {
      s.put(me, writerKey(key));
      return (await promisifyRequest<string | undefined>(s.get(key))) ?? null;
    }),
    setItem: (key, value) => store('readwrite', (s) => {
      const writer = s.get(writerKey(key));
      writer.onsuccess = () => {
        if (writer.result === me) s.put(value, key);
        else onSuperseded();
      };
      return promisifyRequest(s.transaction);
    }).catch(onWriteError),
    removeItem: (key) => del(key, store),
  };
}

/** Reads saved data without claiming it, so a POS open in another tab keeps saving. */
export async function peekSaved(key: string): Promise<string | null> {
  if (typeof indexedDB === 'undefined') return null;
  return (await get<string>(key, createStore('hospos', 'state'))) ?? null;
}
