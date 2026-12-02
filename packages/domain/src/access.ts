// Who may do what. Checked for every command before it runs. This keeps staff to
// their role on a shared terminal; it cannot stop someone who can edit the
// browser's storage. The server (Phase 2) must repeat these checks.
import { permissionLabel, permissionsOfRole, ROLE_LABELS, type Permission, type StaffMember } from '@hospos/shared';
import type { PosData } from './domain';
import type { Commands } from './registry';

export const currentStaff = (d: PosData): StaffMember | undefined => d.staff[d.currentStaffId];

export const isActiveStaff = (staff: StaffMember | undefined): boolean => !!staff && staff.isActive !== false;

export function permissionsOf(d: PosData, staff = currentStaff(d)): readonly Permission[] {
  return staff && isActiveStaff(staff) ? permissionsOfRole(staff.role, d.rolePermissions) : [];
}

export const can = (d: PosData, permission: Permission): boolean => permissionsOf(d).includes(permission);

/** The permission each command needs. TypeScript fails the build if one is missing. */
export const COMMAND_PERMISSIONS: Record<keyof Commands, Permission> = {
  openOrder: 'order.take',
  addItem: 'order.take',
  changeQuantity: 'order.take',
  toggleNote: 'order.take',
  setPax: 'order.take',
  setCustomer: 'order.take',
  createCustomer: 'order.take',
  setOrderType: 'order.take',
  openCounterOrder: 'order.take',
  assignTable: 'order.take',
  sendKot: 'order.take',
  voidLine: 'order.void',
  cancelOrder: 'order.cancel',
  setLineDiscount: 'discount.apply',
  setBillDiscount: 'discount.apply',
  applyCoupon: 'discount.apply',
  printBill: 'bill.print',
  reopenBill: 'bill.reopen',
  setSplitPlan: 'payment.take',
  recordPayment: 'payment.take',
  reversePayment: 'payment.reverse',
  markClean: 'table.manage',
  mergeTables: 'table.manage',
  unmergeTables: 'table.manage',
  transferOrder: 'table.manage',
  createReservation: 'reservation.manage',
  setReservationStatus: 'reservation.manage',
  seatReservation: 'reservation.manage',
  moveTable: 'floor.layout',
  reshapeTable: 'floor.layout',
  setItemAvailability: 'menu.availability',
  saveCategory: 'admin.menu',
  removeCategory: 'admin.menu',
  saveItem: 'admin.menu',
  removeItem: 'admin.menu',
  saveModifier: 'admin.menu',
  removeModifier: 'admin.menu',
  saveZone: 'admin.floor',
  removeZone: 'admin.floor',
  saveTable: 'admin.floor',
  removeTable: 'admin.floor',
  saveInventory: 'admin.stock',
  removeInventory: 'admin.stock',
  saveRecipeLine: 'admin.stock',
  removeRecipeLine: 'admin.stock',
  saveSupplier: 'admin.stock',
  setSupplierActive: 'admin.stock',
  savePurchaseOrder: 'admin.stock',
  placePurchaseOrder: 'admin.stock',
  receivePurchaseOrder: 'admin.stock',
  closePurchaseOrder: 'admin.stock',
  receiveStock: 'admin.stock',
  adjustStock: 'admin.stock',
  countStock: 'admin.stock',
  saveCoupon: 'admin.coupons',
  removeCoupon: 'admin.coupons',
  saveCustomer: 'admin.customers',
  removeCustomer: 'admin.customers',
  saveStaff: 'admin.staff',
  setStaffActive: 'admin.staff',
  saveRolePermissions: 'admin.roles',
  updateOutlet: 'admin.restaurant',
  setRequireSignIn: 'admin.restaurant',
};

export function refusal(d: PosData, command: keyof Commands): string | null {
  const needed = COMMAND_PERMISSIONS[command];
  if (can(d, needed)) return null;
  const staff = currentStaff(d);
  const who = staff ? ROLE_LABELS[staff.role] : 'This user';
  return `${who} is not allowed to: ${permissionLabel(needed).toLowerCase()}.`;
}
