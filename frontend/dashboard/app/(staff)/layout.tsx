'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { RequireStaff } from '../../components/auth/RequireStaff'
import { AppShell } from '../../components/shell/AppShell'
import type { BreadcrumbItem } from '../../components/shell/Breadcrumbs'
import { formatInitials } from '../../lib/format'
import { useLogout, useSession } from '../../lib/session'

function buildBreadcrumbs(pathname: string): BreadcrumbItem[] {
  if (pathname === '/') return [{ label: 'Overview' }]
  const segments = pathname.split('/').filter(Boolean)
  const items: BreadcrumbItem[] = []
  const labels: Record<string, string> = {
    batches: 'Batches',
    students: 'Students',
    attendance: 'Attendance',
    progress: 'Progress',
    announcements: 'Announcements',
  }
  const first = segments[0]
  if (first && labels[first]) {
    if (segments.length > 1) {
      items.push({ label: labels[first], href: `/${first}` })
      items.push({ label: first === 'batches' ? 'Batch details' : 'Student profile' })
    } else {
      items.push({ label: labels[first] })
    }
  }
  return items
}

function StaffShellFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/'
  const { role, user } = useSession()
  const { signOut, isSigningOut } = useLogout()

  const fallbackLabel = role === 'ADMIN' ? 'Admin' : role === 'TEACHER' ? 'Teacher' : 'Staff'
  const hasRealName = Boolean(user?.name && user.name.trim().length > 0)
  const resolvedName = hasRealName ? user!.name!.trim() : fallbackLabel
  const initials = hasRealName
    ? formatInitials(user!.name, role === 'ADMIN' ? 'AD' : role === 'TEACHER' ? 'TC' : 'ST')
    : role === 'ADMIN'
      ? 'AD'
      : role === 'TEACHER'
        ? 'TC'
        : 'ST'

  return (
    <AppShell
      role={role === 'ADMIN' || role === 'TEACHER' ? role : undefined}
      staffName={resolvedName}
      staffInitials={initials}
      breadcrumbs={buildBreadcrumbs(pathname)}
      onSignOut={() => { void signOut() }}
      signingOut={isSigningOut}
    >
      {children}
    </AppShell>
  )
}

export default function StaffLayout({ children }: { children: ReactNode }) {
  return (
    <RequireStaff>
      <StaffShellFrame>{children}</StaffShellFrame>
    </RequireStaff>
  )
}
