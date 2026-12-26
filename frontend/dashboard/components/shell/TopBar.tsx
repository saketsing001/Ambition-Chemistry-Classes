'use client'

import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { LogOutIcon, MenuIcon } from '../ui/Icons'
import { Breadcrumbs } from './Breadcrumbs'
import type { BreadcrumbItem } from './Breadcrumbs'
import type { StaffRole } from './nav'

export interface TopBarProps {
  breadcrumbs?: BreadcrumbItem[]
  /** Verified role from the server session. Display-only — never a role switcher. */
  role?: StaffRole | null
  /** Real staff name from the server session, or null when unavailable. */
  staffName?: string | null
  /** Optional precomputed 1-2 character initials. Derived safely from staffName or role when omitted. */
  staffInitials?: string | null
  onOpenMobileNav: () => void
  mobileNavOpen: boolean
  menuButtonRef?: { current: HTMLButtonElement | null }
  onSignOut?: () => void
  signingOut?: boolean
}

function getDisplayInitials(
  staffInitials?: string | null,
  staffName?: string | null,
  role?: StaffRole | null,
): string {
  const explicit = staffInitials?.trim()
  if (explicit) return explicit.slice(0, 2).toUpperCase()

  const cleaned = staffName?.trim()
  if (cleaned) {
    const parts = cleaned.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
    }
    return parts[0].slice(0, 2).toUpperCase()
  }

  if (role === 'ADMIN') return 'AD'
  if (role === 'TEACHER') return 'TC'
  return 'ST'
}

export function TopBar({
  breadcrumbs = [],
  role,
  staffName,
  staffInitials,
  onOpenMobileNav,
  mobileNavOpen,
  menuButtonRef,
  onSignOut,
  signingOut = false,
}: TopBarProps) {
  const displayName = staffName?.trim() || (role === 'ADMIN' ? 'Admin' : role === 'TEACHER' ? 'Teacher' : 'Staff member')
  const initials = getDisplayInitials(staffInitials, staffName, role)

  return (
    <header className="amb-topbar">
      <div className="amb-topbar-left">
        <button
          ref={(el) => {
            if (menuButtonRef) menuButtonRef.current = el
          }}
          type="button"
          className="amb-topbar-menu-btn"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          aria-expanded={mobileNavOpen}
          aria-controls="amb-sidebar-nav"
        >
          <MenuIcon size={20} />
        </button>
        <Breadcrumbs items={breadcrumbs} />
      </div>

      <div className="amb-topbar-right">
        {role ? (
          <Badge
            tone={role === 'ADMIN' ? 'blue' : 'sage'}
            aria-label={`Signed in role: ${role === 'ADMIN' ? 'Admin' : 'Teacher'}`}
          >
            {role === 'ADMIN' ? 'Admin' : 'Teacher'}
          </Badge>
        ) : null}

        <div className="amb-topbar-user">
          <span className="amb-avatar" aria-hidden="true">
            {initials}
          </span>
          <span className="amb-topbar-user-name" title={displayName}>
            {displayName}
          </span>
        </div>

        {onSignOut ? (
          <>
            <span className="amb-topbar-divider" aria-hidden="true" />
            <Button
              variant="ghost"
              size="sm"
              onClick={onSignOut}
              loading={signingOut}
              leftIcon={<LogOutIcon size={16} />}
            >
              Sign out
            </Button>
          </>
        ) : null}
      </div>
    </header>
  )
}
