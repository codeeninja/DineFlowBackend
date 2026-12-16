/**
 * Per-restaurant module licensing (platform superadmin feature toggles).
 *
 * This is the single source of truth for which feature "modules" exist and
 * can be licensed per restaurant - both the seeding/validation logic
 * (server/src/services/moduleLicensingService.ts, server/src/validation/
 * moduleLicensingSchemas.ts) and the client UI (client/src/types/
 * moduleLicensing.ts mirrors this list) key off of it, so a module is only
 * ever added/removed in one place.
 *
 * Deliberately excludes things that are core to running a restaurant at all
 * (auth, the restaurant profile itself, core order-taking) - those are never
 * "a module a lower plan doesn't get", just the floor every restaurant
 * stands on. Everything below is a real, separately-navigable feature area
 * from the dashboard nav (see client/src/components/layout/navConfig.ts) or
 * route tree (server/src/routes/index.ts) that a plan could plausibly gate.
 */
export const MODULE_KEYS = [
  'menu',
  'tables',
  'reservations',
  'kitchen',
  'billing',
  'inventory',
  'customers',
  'loyalty',
  'reports',
  'reports_advanced',
  'staff',
  'attendance',
  'error_monitor',
  'link_manager',
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

export function isModuleKey(value: string): value is ModuleKey {
  return (MODULE_KEYS as readonly string[]).includes(value);
}

export interface ModuleDefinition {
  key: ModuleKey;
  label: string;
  description: string;
}

export const MODULE_DEFINITIONS: Record<ModuleKey, ModuleDefinition> = {
  menu: {
    key: 'menu',
    label: 'Menu Management',
    description: 'Categories, menu items, variants and add-ons.',
  },
  tables: {
    key: 'tables',
    label: 'Floor & Table Management',
    description: 'Floors, tables, QR codes and table sessions.',
  },
  reservations: {
    key: 'reservations',
    label: 'Reservations',
    description: 'Taking and managing table reservations.',
  },
  kitchen: {
    key: 'kitchen',
    label: 'Kitchen Display',
    description: 'Live kitchen order queue and item status updates.',
  },
  billing: {
    key: 'billing',
    label: 'Billing & Payments',
    description: 'Invoices, payments, refunds and payment methods.',
  },
  inventory: {
    key: 'inventory',
    label: 'Inventory & Purchasing',
    description: 'Suppliers, ingredients, recipes, purchase orders and stock tracking.',
  },
  customers: {
    key: 'customers',
    label: 'Customer CRM',
    description: 'Customer records, order history and feedback.',
  },
  loyalty: {
    key: 'loyalty',
    label: 'Loyalty Program',
    description: 'Configurable loyalty accrual/redemption rules and tiers.',
  },
  reports: {
    key: 'reports',
    label: 'Reports & Analytics',
    description: 'Daily sales, category and item-wise sales reports.',
  },
  reports_advanced: {
    key: 'reports_advanced',
    label: 'Advanced Reports & Exports',
    description: 'Payment/channel/order-type breakdowns, cancellation analysis and CSV/Excel exports.',
  },
  staff: {
    key: 'staff',
    label: 'Staff Management',
    description: 'Adding staff accounts and assigning roles.',
  },
  attendance: {
    key: 'attendance',
    label: 'Staff Attendance',
    description: 'Clock-in/out, daily roster, manager override and CSV export.',
  },
  error_monitor: {
    key: 'error_monitor',
    label: 'System Error Monitor',
    description: "A persisted log of this restaurant's server-side errors.",
  },
  link_manager: {
    key: 'link_manager',
    label: 'Link Manager',
    description: 'Branded short links with click tracking for marketing use.',
  },
};

export const MODULE_DEFINITION_LIST: ModuleDefinition[] = MODULE_KEYS.map((key) => MODULE_DEFINITIONS[key]);
