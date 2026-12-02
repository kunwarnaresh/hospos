import { useState } from 'react';
import { Button } from './ui/button';
import { Modal } from './ui/dialog';
import { Input } from './ui/input';

interface Props {
  title: string;
  suggestions: string[];
  confirmLabel: string;
  onClose: () => void;
  /** Return true to close the dialog. */
  onConfirm: (reason: string) => boolean;
}

export function ReasonDialog({ title, suggestions, confirmLabel, onClose, onConfirm }: Props) {
  const [reason, setReason] = useState('');
  return (
    <Modal open onClose={onClose} title={title}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (onConfirm(reason)) onClose();
        }}
      >
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <Button key={s} size="sm" active={reason === s} onClick={() => setReason(s)}>{s}</Button>
          ))}
        </div>
        <Input aria-label="Reason" placeholder="Reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button type="submit" variant="danger" size="lg" className="w-full" disabled={!reason.trim()}>
          {confirmLabel}
        </Button>
      </form>
    </Modal>
  );
}
