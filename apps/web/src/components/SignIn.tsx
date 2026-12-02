import { ROLE_LABELS, type Id } from '@hospos/shared';
import { useState } from 'react';
import { isActiveStaff } from '@hospos/domain';
import { account, usePos } from '@/store/posStore';
import { switchUser } from '@/store/sync';
import { useUi } from '@/store/uiStore';
import { Button } from './ui/button';
import { Input } from './ui/input';

/** Pick a person, then enter their PIN. */
export function SignIn({ onDone }: { onDone?: () => void }) {
  const staff = usePos((s) => s.data.staff);
  const signIn = usePos((s) => s.signIn);
  const toast = useUi((s) => s.toast);
  const [staffId, setStaffId] = useState<Id | null>(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const people = Object.values(staff)
    .filter((s) => isActiveStaff(s) && s.pinHash)
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!staffId || busy) return;
        setBusy(true);
        // A business account is checked by the server; the demo checks on this device.
        const local = account ? null : signIn(staffId, pin);
        const problem = local ? (local.ok ? null : local.error) : await switchUser(staffId, pin);
        setBusy(false);
        setPin('');
        if (problem) toast('error', problem);
        else onDone?.();
      }}
    >
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Who are you?">
        {people.map((person) => (
          <Button key={person.id} size="lg" className="flex-col gap-0 py-2" active={staffId === person.id}
            onClick={() => { setStaffId(person.id); setPin(''); }}>
            <span>{person.fullName}</span>
            <span className="text-xs font-normal">{ROLE_LABELS[person.role]}</span>
          </Button>
        ))}
      </div>
      <Input type="password" inputMode="numeric" autoComplete="off" maxLength={6} aria-label="PIN" placeholder="PIN"
        value={pin} disabled={!staffId} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
      <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy || !staffId || pin.length < 4}>Sign in</Button>
    </form>
  );
}
