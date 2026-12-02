declare module '@hospos/db/local-cluster' {
  export function stopCluster(root: string, options?: { remove?: boolean }): void;
  export function startCluster(options: { root: string; database: string; throwaway?: boolean }): Promise<{
    ownerUrl: string;
    appUrl: string;
    applied: string[];
    stop: () => void;
  }>;
}
