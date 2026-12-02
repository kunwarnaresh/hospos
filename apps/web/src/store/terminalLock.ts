let granted: Promise<void> | null = null;

/**
 * Resolves once this tab is the only one allowed to write the saved POS state.
 * The lock is held until the tab closes. Browsers expose Web Locks only in secure
 * contexts (HTTPS or localhost); elsewhere this resolves immediately.
 */
export function acquireTerminalLock(name: string): Promise<void> {
  return (granted ??= new Promise<void>((resolve) => {
    if (!navigator.locks) {
      resolve();
      return;
    }
    void navigator.locks.request(name, () => {
      resolve();
      return new Promise<never>(() => {});
    });
  }));
}
