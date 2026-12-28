export type StaffRole = 'admin' | 'employee';

export interface StaffNavItem {
  label: string;
  route: string;
  icon: string;
  group: StaffNavGroupId;
  roles: StaffRole[];
  exact?: boolean;
  /** Zähler am Eintrag: offene Etiketten (neue Artikel und Preisänderungen) oder zum Zählen vorgemerkte Artikel */
  badge?: 'labelQueue' | 'countRequests';
}

export type StaffNavGroupId = 'general' | 'orders' | 'logistics' | 'assortment' | 'team';

export interface StaffNavGroup {
  id: StaffNavGroupId;
  label: string;
  items: StaffNavItem[];
}

/** Reihenfolge und Überschriften der Gruppen im Benutzermenü. */
const STAFF_NAV_GROUPS: Array<{ id: StaffNavGroupId; label: string }> = [
  { id: 'general', label: 'Allgemein' },
  { id: 'orders', label: 'Bestellungen' },
  { id: 'assortment', label: 'Sortiment & Preise' },
  { id: 'logistics', label: 'Lager & Logistik' },
  { id: 'team', label: 'Team & Verwaltung' },
];

/** Alle Bereiche für Mitarbeiter und Admins (gleiche Einträge wie die Schnellzugriffe im Dashboard). */
export const STAFF_NAV_ITEMS: StaffNavItem[] = [
  { label: 'Dashboard', route: '/admin', icon: 'dashboard', group: 'general', roles: ['admin', 'employee'], exact: true },
  { label: 'Online-Shop', route: '/products', icon: 'storefront', group: 'general', roles: ['admin', 'employee'] },

  { label: 'Bestellungsübersicht', route: '/order-overview', icon: 'receipt_long', group: 'orders', roles: ['admin', 'employee'] },
  { label: 'Aufträge erstellen', route: '/customer-orders', icon: 'add_box', group: 'orders', roles: ['admin', 'employee'] },
  { label: 'Kommissionierung', route: '/picking', icon: 'checklist', group: 'orders', roles: ['admin', 'employee'], exact: true },
  { label: 'Bestellmonitor', route: '/picking/monitor', icon: 'tv', group: 'orders', roles: ['admin', 'employee'] },
  { label: 'Offene Rechnungen', route: '/open-invoices', icon: 'receipt', group: 'orders', roles: ['admin'] },

  { label: 'Lagerbestand / Inventur', route: '/inventory', icon: 'warehouse', group: 'logistics', roles: ['admin', 'employee'], badge: 'countRequests' },
  { label: 'Etikettendruck', route: '/label-management', icon: 'sell', group: 'logistics', roles: ['admin', 'employee'], badge: 'labelQueue' },
  { label: 'Routenplanung', route: '/route-planning', icon: 'map', group: 'logistics', roles: ['admin', 'employee'] },
  { label: 'Geräte-Tracking', route: '/device-tracking', icon: 'location_on', group: 'logistics', roles: ['admin'] },

  { label: 'Produktverwaltung', route: '/product-management', icon: 'inventory_2', group: 'assortment', roles: ['admin', 'employee'] },
  { label: 'Angebote verwalten', route: '/offers', icon: 'percent', group: 'assortment', roles: ['admin'], exact: true },
  { label: 'Kundenpreise Übersicht', route: '/customer-price-overview', icon: 'payments', group: 'assortment', roles: ['admin'] },

  { label: 'Mitarbeiteransicht', route: '/employees', icon: 'groups', group: 'team', roles: ['admin'] },
  { label: 'Mitarbeiterplanung', route: '/mitarbeiterplanung', icon: 'calendar_month', group: 'team', roles: ['admin'] },
  { label: 'User Management', route: '/user-management', icon: 'manage_accounts', group: 'team', roles: ['admin'] },
  { label: 'Reports & Analysen', route: '/reports', icon: 'analytics', group: 'team', roles: ['admin'] },
];

/** Gruppierte Bereiche für eine Rolle; Kunden (und unbekannte Rollen) bekommen keine. */
export function staffNavGroupsFor(role: string | null | undefined): StaffNavGroup[] {
  if (role !== 'admin' && role !== 'employee') return [];
  return STAFF_NAV_GROUPS.map((group) => ({
    ...group,
    items: STAFF_NAV_ITEMS.filter((item) => item.group === group.id && item.roles.includes(role)),
  })).filter((group) => group.items.length > 0);
}

export function normalizeAppPath(url: string): string {
  return (url.split('?')[0].split('#')[0] || '/').replace(/\/+$/, '') || '/';
}

export function isStaffNavItemActive(item: StaffNavItem, url: string): boolean {
  const path = normalizeAppPath(url);
  if (item.exact) return path === item.route;
  return path === item.route || path.startsWith(`${item.route}/`);
}
