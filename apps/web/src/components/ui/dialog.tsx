import * as Radix from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** `sheet` slides in from the right edge. */
  side?: 'center' | 'sheet';
  className?: string;
  children: ReactNode;
}

export function Modal({ open, onClose, title, description, side = 'center', className, children }: ModalProps) {
  // Read during the first render, before the dialog takes focus.
  const [opener] = useState(() => document.activeElement);
  return (
    <Radix.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Radix.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          onCloseAutoFocus={(event) => {
            if (!(opener instanceof HTMLElement) || !opener.isConnected) return;
            event.preventDefault();
            opener.focus();
          }}
          className={cn(
            'fixed z-50 flex flex-col border-line bg-surface text-fg shadow-2xl',
            side === 'center'
              ? 'left-1/2 top-1/2 max-h-[92vh] w-[min(94vw,32rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border'
              : 'inset-y-0 right-0 w-[min(94vw,24rem)] border-l',
            className,
          )}
        >
          <header className="flex items-start justify-between gap-3 border-b border-line p-4">
            <div>
              <Radix.Title className="text-lg font-bold">{title}</Radix.Title>
              {description && <Radix.Description className="text-sm text-muted">{description}</Radix.Description>}
            </div>
            <Radix.Close className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-surface-2" aria-label="Close">
              <X className="size-5" />
            </Radix.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
