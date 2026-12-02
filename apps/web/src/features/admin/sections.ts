import type { ComponentType } from 'react';
import { can, currentStaff } from '@hospos/domain';
import type { PosData } from '@hospos/domain';
import { BackupSection } from './BackupSection';
import { ChannelsSection } from './ChannelsSection';
import { CouponsSection } from './CouponsSection';
import { CustomersSection } from './CustomersSection';
import { DashboardSection } from './DashboardSection';
import { FloorSection } from './FloorSection';
import { MenuSection } from './MenuSection';
import { PurchasingSection } from './PurchasingSection';
import { ReportsSection } from './ReportsSection';
import { RestaurantSection } from './RestaurantSection';
import { RolesSection } from './RolesSection';
import { StaffSection } from './StaffSection';
import { StockSection } from './StockSection';

interface AdminSection {
  path: string;
  label: string;
  component: ComponentType;
  allowed: (d: PosData) => boolean;
}

export const ADMIN_SECTIONS: AdminSection[] = [
  { path: 'dashboard', label: 'Dashboard', component: DashboardSection, allowed: (d) => can(d, 'report.view') },
  { path: 'reports', label: 'Reports', component: ReportsSection, allowed: (d) => can(d, 'report.view') },
  { path: 'restaurant', label: 'Restaurant', component: RestaurantSection, allowed: (d) => can(d, 'admin.restaurant') },
  { path: 'menu', label: 'Menu', component: MenuSection, allowed: (d) => can(d, 'admin.menu') || can(d, 'menu.availability') },
  { path: 'tables', label: 'Tables and zones', component: FloorSection, allowed: (d) => can(d, 'admin.floor') },
  { path: 'stock', label: 'Stock and recipes', component: StockSection, allowed: (d) => can(d, 'admin.stock') },
  { path: 'purchasing', label: 'Purchasing', component: PurchasingSection, allowed: (d) => can(d, 'admin.stock') },
  { path: 'staff', label: 'Staff', component: StaffSection, allowed: (d) => can(d, 'admin.staff') },
  { path: 'roles', label: 'Roles and permissions', component: RolesSection, allowed: (d) => can(d, 'admin.roles') },
  { path: 'coupons', label: 'Coupons', component: CouponsSection, allowed: (d) => can(d, 'admin.coupons') },
  { path: 'customers', label: 'Customers', component: CustomersSection, allowed: (d) => can(d, 'admin.customers') },
  { path: 'backup', label: 'Backup', component: BackupSection, allowed: (d) => currentStaff(d)?.role === 'OWNER' },
  { path: 'channels', label: 'Delivery apps', component: ChannelsSection, allowed: (d) => currentStaff(d)?.role === 'OWNER' },
];
