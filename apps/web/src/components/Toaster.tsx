import { useEffect } from 'react';
import { cn } from '@/lib/utils';
import { useUi, type Toast } from '@/store/uiStore';

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useUi((s) => s.dismiss);
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), toast.tone === 'error' ? 6000 : 2500);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);
  return (
    <button
      type="button"
      onClick={() => dismiss(toast.id)}
      className={cn(
        'pointer-events-auto rounded-lg border-2 bg-surface px-4 py-3 text-left text-sm font-semibold shadow-xl',
        toast.tone === 'error' ? 'border-dirty' : 'border-ok',
      )}
    >
      {toast.message}
    </button>
  );
}

export function Toaster() {
  const toasts = useUi((s) => s.toasts);
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed left-1/2 top-3 z-[60] flex w-[min(92vw,28rem)] -translate-x-1/2 flex-col gap-2">
      {toasts.map((t) => <ToastItem key={t.id} toast={t} />)}
    </div>
  );
}
