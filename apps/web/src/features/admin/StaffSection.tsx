import { hashPin, isValidPin, ROLE_LABELS, STAFF_ROLES, type StaffMember, type StaffRole } from '@hospos/shared';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { uuid } from '@/lib/uuid';
import { isActiveStaff } from '@hospos/domain';
import { act, usePos } from '@/store/posStore';
import { useUi } from '@/store/uiStore';
import { DEFAULT_OWNER } from '@hospos/domain';
import { ConfirmButton, DataTable, FormDialog, saved, Section } from './ui';

export function StaffSection() {
  const data = usePos((s) => s.data);
  const [editing, setEditing] = useState<StaffMember | 'new' | null>(null);
  const staff = Object.values(data.staff).sort((a, b) => a.fullName.localeCompare(b.fullName));
  const current = editing && editing !== 'new' ? editing : null;
  const publicPin = useMemo(
    () => Object.values(data.staff).filter((s) => s.role === 'OWNER' && s.pinSalt && isActiveStaff(s)
      && hashPin(DEFAULT_OWNER.pin, s.pinSalt) === s.pinHash),
    [data.staff],
  );

  return (
    <Section title="Staff" hint="Staff are deactivated rather than deleted, so old orders keep their names."
      action={<Button variant="primary" onClick={() => setEditing('new')}>Add staff</Button>}>
      {publicPin.length > 0 && (
        <p role="note" className="rounded-lg border border-busy bg-busy/10 p-3 text-sm">
          {publicPin.map((s) => s.fullName).join(', ')} still uses the sample PIN {DEFAULT_OWNER.pin}. Change it before others use this terminal.
        </p>
      )}
      <DataTable
        label="Staff" rows={staff} rowKey={(s) => s.id} empty="No staff yet." search={(s) => `${s.fullName} ${ROLE_LABELS[s.role]}`}
        columns={[
          { header: 'Name', cell: (s) => <>{s.fullName}{s.id === data.currentStaffId && <span className="block text-xs text-muted">Signed in</span>}</> },
          { header: 'Role', cell: (s) => ROLE_LABELS[s.role] },
          { header: 'PIN', cell: (s) => (s.pinHash ? 'Set' : <span className="text-busy">Not set</span>) },
          { header: 'Status', cell: (s) => (isActiveStaff(s) ? <span className="text-ok">Active</span> : <span className="text-muted">Inactive</span>) },
        ]}
        actions={(s) => (
          <>
            <Button size="sm" aria-label={`Edit ${s.fullName}`} onClick={() => setEditing(s)}>Edit</Button>
            {isActiveStaff(s) ? (
              <ConfirmButton label="Deactivate" name={s.fullName} title={`Deactivate ${s.fullName}?`} confirmLabel="Deactivate"
                message="They can no longer sign in." onConfirm={() => act('setStaffActive', { id: s.id, isActive: false })} />
            ) : (
              <Button size="sm" aria-label={`Reactivate ${s.fullName}`} onClick={() => act('setStaffActive', { id: s.id, isActive: true })}>Reactivate</Button>
            )}
          </>
        )}
      />
      {editing && (
        <FormDialog
          title={current ? `Edit ${current.fullName}` : 'New staff member'}
          fields={[
            { name: 'fullName', label: 'Full name', type: 'text', maxLength: 160 },
            { name: 'role', label: 'Role', type: 'select', options: STAFF_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })) },
            { name: 'pin', label: current ? 'New PIN' : 'PIN', type: 'password', maxLength: 6, hint: current ? 'Leave blank to keep the current PIN.' : '4 to 6 digits.' },
          ]}
          initial={{ fullName: current?.fullName ?? '', role: current?.role ?? 'CASHIER', pin: '' }}
          onClose={() => setEditing(null)}
          onSubmit={(v) => {
            const pin = String(v.pin);
            if (pin && !isValidPin(pin)) {
              useUi.getState().toast('error', 'A PIN is 4 to 6 digits.');
              return false;
            }
            const pinSalt = uuid();
            const result = act('saveStaff', {
              id: current?.id, fullName: String(v.fullName), role: v.role as StaffRole,
              ...(pin ? { pinSalt, pinHash: hashPin(pin, pinSalt) } : {}),
            });
            if (result.ok) saved('Staff saved.');
            return result.ok;
          }}
        />
      )}
    </Section>
  );
}
