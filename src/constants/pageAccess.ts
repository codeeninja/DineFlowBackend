/**
 * Page-level access control: the fixed list of dashboard "pages" a
 * restaurant user can be granted or denied access to, independent of the
 * existing ACTION-level permissions (menu.view, staff.manage, etc. - see
 * server/src/seeders/20260101000001-seed-roles-and-permissions.js).
 *
 * This is NOT a new dynamic/arbitrary concept - it is a 1:1 formalization of
 * the dashboard nav items already defined in
 * client/src/components/layout/navConfig.ts. Each `key` below corresponds to
 * exactly one `navItems` entry there (by its `to` path), and `defaultRoles`
 * mirrors that entry's `roles` array EXACTLY (`null` means the nav item has
 * no `roles` restriction - every role sees it by default).
 *
 * IMPORTANT: if navConfig.ts's nav items or their `roles` arrays ever change,
 * this file must be updated to match - see
 * server/src/services/pageAccessService.ts for the resolution engine that
 * consumes `isPageAllowedByDefault` below as the final fallback tier (after
 * per-user and per-role overrides, see RolePageAccess/UserPageAccessOverride).
 */

export const PAGE_KEYS = [
  'dashboard',
  'menu',
  'tables',
  'reservations',
  'orders',
  'kitchen',
  'billing',
  'inventory',
  'customers',
  'reports',
  'staff',
  'roles',
  'attendance',
  'settings',
  'error_monitor',
  'link_manager',
] as const;

export type PageKey = (typeof PAGE_KEYS)[number];

export interface PageDefinition {
  key: PageKey;
  label: string;
  /**
   * Roles allowed to see this page by default, when no RolePageAccess or
   * UserPageAccessOverride row says otherwise. `null` means every role is
   * allowed by default (the matching navConfig.ts entry has no `roles` array).
   */
  defaultRoles: string[] | null;
}

// Order mirrors client/src/components/layout/navConfig.ts's `navItems` array.
export const PAGE_DEFINITIONS: PageDefinition[] = [
  { key: 'dashboard', label: 'Dashboard', defaultRoles: null },
  { key: 'menu', label: 'Menu', defaultRoles: null },
  { key: 'tables', label: 'Tables', defaultRoles: null },
  { key: 'reservations', label: 'Reservations', defaultRoles: null },
  { key: 'orders', label: 'Orders', defaultRoles: null },
  { key: 'kitchen', label: 'Kitchen', defaultRoles: null },
  { key: 'billing', label: 'Billing', defaultRoles: null },
  { key: 'inventory', label: 'Inventory', defaultRoles: null },
  { key: 'customers', label: 'Customers', defaultRoles: ['owner', 'manager', 'cashier', 'waiter'] },
  { key: 'reports', label: 'Reports', defaultRoles: ['owner', 'manager'] },
  { key: 'staff', label: 'Staff', defaultRoles: ['owner', 'manager'] },
  // staff.manage is owner-only per the current seed grants - see
  // client/src/components/layout/navConfig.ts's 'Roles' nav item.
  { key: 'roles', label: 'Roles', defaultRoles: ['owner'] },
  { key: 'attendance', label: 'Attendance', defaultRoles: ['owner', 'manager'] },
  { key: 'settings', label: 'Settings', defaultRoles: ['owner', 'manager'] },
  { key: 'error_monitor', label: 'Error Monitor', defaultRoles: ['owner', 'manager'] },
  { key: 'link_manager', label: 'Link Manager', defaultRoles: ['owner', 'manager'] },
];

const PAGE_DEFINITION_BY_KEY = new Map(PAGE_DEFINITIONS.map((def) => [def.key, def]));

export function isValidPageKey(key: string): key is PageKey {
  return PAGE_DEFINITION_BY_KEY.has(key as PageKey);
}

/**
 * The static default for (pageKey, roleName) - i.e. what navConfig.ts's
 * client-side `roles` check already resolves to today, with no overrides
 * involved at all. This is tier 3 (last resort) of the resolution order
 * implemented in pageAccessService.ts.
 */
export function isPageAllowedByDefault(pageKey: PageKey, roleName: string): boolean {
  const def = PAGE_DEFINITION_BY_KEY.get(pageKey);
  if (!def) return false;
  if (def.defaultRoles === null) return true;
  return def.defaultRoles.includes(roleName);
}
