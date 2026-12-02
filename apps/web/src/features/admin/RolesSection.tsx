import { permissionsOfRole, PERMISSIONS, ROLE_LABELS, STAFF_ROLES, type StaffRole } from '@hospos/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { can, currentStaff } from '@hospos/domain';
import { act, usePos } from '@/store/posStore';
import { FieldInput, Section } from './ui';

export function RolesSection() {
  const data = usePos((s) => s.data);
  const [role, setRole] = useState<StaffRole>('CASHIER');
  const allowed = permissionsOfRole(role, data.rolePermissions);
  const mine = currentStaff(data)?.role === role;
  const locked = role === 'OWNER' ? 'The owner always has every permission.'
    : mine ? 'You cannot change your own role.' : null;
  const groups = [...new Set(PERMISSIONS.map((p) => p.group))];

  return (
    <div className="max-w-3xl">
      <Section title="Roles and permissions" hint="Choose a role, then tick what people with that role may do. Changes save at once.">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Role">
          {STAFF_ROLES.map((r) => <Button key={r} size="sm" active={role === r} onClick={() => setRole(r)}>{ROLE_LABELS[r]}</Button>)}
        </div>
        {locked && <p role="note" className="text-sm text-muted">{locked}</p>}
        {groups.map((group) => (
          <fieldset key={group} className="rounded-xl border border-line bg-surface p-3">
            <legend className="px-1 text-sm font-bold text-muted">{group}</legend>
            {PERMISSIONS.filter((p) => p.group === group).map((permission) => (
              <div key={permission.id} className={locked || !can(data, permission.id) ? 'pointer-events-none opacity-60' : undefined}>
                <FieldInput
                  field={{ name: permission.id, label: permission.label, type: 'checkbox' }}
                  value={allowed.includes(permission.id)}
                  onChange={(on) => {
                    if (locked) return;
                    const next = on === true ? [...allowed, permission.id] : allowed.filter((p) => p !== permission.id);
                    act('saveRolePermissions', { role, permissions: next });
                  }}
                />
              </div>
            ))}
          </fieldset>
        ))}
      </Section>
    </div>
  );
}
