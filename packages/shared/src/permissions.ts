import { STAFF_ROLES, type StaffRole } from './enums';

/** Everything a role can be allowed to do. The server must enforce the same list. */
export const PERMISSIONS = [
  { id: 'order.take', group: 'Orders and billing', label: 'Take orders and send them to the kitchen' },
  { id: 'order.void', group: 'Orders and billing', label: 'Void items already sent to the kitchen' },
  { id: 'order.cancel', group: 'Orders and billing', label: 'Cancel orders' },
  { id: 'discount.apply', group: 'Orders and billing', label: 'Give discounts and coupons' },
  { id: 'bill.print', group: 'Orders and billing', label: 'Print bills' },
  { id: 'bill.reopen', group: 'Orders and billing', label: 'Reopen printed bills' },
  { id: 'payment.take', group: 'Orders and billing', label: 'Take payments and split bills' },
  { id: 'payment.reverse', group: 'Orders and billing', label: 'Reverse payments' },
  { id: 'table.manage', group: 'Floor', label: 'Clean, merge and move tables' },
  { id: 'reservation.manage', group: 'Floor', label: 'Manage bookings and the waitlist' },
  { id: 'floor.layout', group: 'Floor', label: 'Arrange the floor plan' },
  { id: 'menu.availability', group: 'Administration', label: 'Mark menu items available or sold out' },
  { id: 'admin.menu', group: 'Administration', label: 'Edit the menu' },
  { id: 'admin.floor', group: 'Administration', label: 'Edit zones and tables' },
  { id: 'admin.stock', group: 'Administration', label: 'Manage stock, recipes, suppliers and purchasing' },
  { id: 'admin.coupons', group: 'Administration', label: 'Edit coupons' },
  { id: 'admin.customers', group: 'Administration', label: 'Edit customers' },
  { id: 'admin.staff', group: 'Administration', label: 'Manage staff' },
  { id: 'admin.roles', group: 'Administration', label: 'Change what roles may do' },
  { id: 'admin.restaurant', group: 'Administration', label: 'Edit restaurant details and settings' },
  { id: 'report.view', group: 'Reports', label: 'See the dashboard and sales reports' },
] as const;

export type Permission = (typeof PERMISSIONS)[number]['id'];

export const ALL_PERMISSIONS: readonly Permission[] = PERMISSIONS.map((p) => p.id);

export const permissionLabel = (id: Permission): string => PERMISSIONS.find((p) => p.id === id)!.label;

export const ROLE_LABELS: Record<StaffRole, string> = {
  OWNER: 'Owner',
  OUTLET_MANAGER: 'Outlet manager',
  CASHIER: 'Cashier',
  CAPTAIN_WAITER: 'Captain / waiter',
  CHEF_KDS: 'Chef',
  INVENTORY_MANAGER: 'Inventory manager',
};

export type RolePermissions = Record<StaffRole, Permission[]>;

/** Starting point for a new restaurant. The owner can change all but their own role. */
export function defaultRolePermissions(): RolePermissions {
  const roles: RolePermissions = {
    OWNER: [...ALL_PERMISSIONS],
    OUTLET_MANAGER: ALL_PERMISSIONS.filter((p) => p !== 'admin.roles' && p !== 'admin.restaurant'),
    CASHIER: ['order.take', 'order.cancel', 'discount.apply', 'bill.print', 'bill.reopen', 'payment.take',
      'table.manage', 'reservation.manage'],
    CAPTAIN_WAITER: ['order.take', 'bill.print', 'table.manage', 'reservation.manage'],
    CHEF_KDS: ['menu.availability'],
    INVENTORY_MANAGER: ['menu.availability', 'admin.stock'],
  };
  return roles;
}

/** The owner always has everything, so nobody can lock the restaurant out. */
export function permissionsOfRole(role: StaffRole, configured: RolePermissions): readonly Permission[] {
  if (role === 'OWNER') return ALL_PERMISSIONS;
  return STAFF_ROLES.includes(role) ? configured[role] ?? [] : [];
}
