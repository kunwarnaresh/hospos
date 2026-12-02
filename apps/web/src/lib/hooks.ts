import { useSyncExternalStore } from 'react';

function ticker(periodMs: number) {
  let now = new Date();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!timer) {
        now = new Date();
        timer = setInterval(() => {
          now = new Date();
          listeners.forEach((l) => l());
        }, periodMs);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          clearInterval(timer);
          timer = undefined;
        }
      };
    },
    snapshot: () => now,
  };
}

const everySecond = ticker(1000);
const everyHalfMinute = ticker(30_000);

/** Shared clock. Use 'second' only for visible running timers. */
export function useNow(resolution: 'second' | 'slow' = 'slow'): Date {
  const clock = resolution === 'second' ? everySecond : everyHalfMinute;
  return useSyncExternalStore(clock.subscribe, clock.snapshot);
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener('online', listener);
      window.addEventListener('offline', listener);
      return () => {
        window.removeEventListener('online', listener);
        window.removeEventListener('offline', listener);
      };
    },
    () => navigator.onLine,
  );
}
