export type StaffRole = 'ADMIN' | 'TEACHER'

export type NavIconKey =
  | 'overview'
  | 'batches'
  | 'students'
  | 'attendance'
  | 'progress'
  | 'announcements'

export interface NavItem {
  id: NavIconKey
  label: string
  href: string
  icon: NavIconKey
  /** If defined, only verified accounts with one of these roles see this item. */
  roles?: readonly StaffRole[]
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    href: '/',
    icon: 'overview',
  },
  {
    id: 'batches',
    label: 'Batches',
    href: '/batches',
    icon: 'batches',
  },
  {
    id: 'students',
    label: 'Students',
    href: '/students',
    icon: 'students',
  },
  {
    id: 'attendance',
    label: 'Attendance',
    href: '/attendance',
    icon: 'attendance',
  },
  {
    id: 'progress',
    label: 'Progress',
    href: '/progress',
    icon: 'progress',
  },
  {
    id: 'announcements',
    label: 'Announcements',
    href: '/announcements',
    icon: 'announcements',
    roles: ['ADMIN'],
  },
] as const

export function getVisibleNavItems(role?: StaffRole | null): NavItem[] {
  return NAV_ITEMS.filter((item) => {
    if (!item.roles) return true
    if (!role) return false
    return item.roles.includes(role)
  })
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.href === '/') {
    return pathname === '/'
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`)
}
