'use client'

import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { BreadcrumbItem } from './Breadcrumbs'
import type { StaffRole } from './nav'
import { Sidebar } from './Sidebar'
import { TopBar } from './TopBar'

export interface AppShellProps {
  /** Verified role from the server session. Controls nav visibility and display-only role badge. */
  role?: StaffRole | null
  /** Real staff name from the server session (null/undefined falls back neutrally). */
  staffName?: string | null
  /** Optional explicit initials for the header avatar. */
  staffInitials?: string | null
  /** Optional academic session chip shown at the bottom of the sidebar only when provided. */
  academicSession?: string | null
  /** Breadcrumbs rendered in the top bar. */
  breadcrumbs?: BreadcrumbItem[]
  /** Sign-out handler wired to session logout. */
  onSignOut?: () => void
  /** Loading state for the sign-out button to prevent duplicate submissions. */
  signingOut?: boolean
  /** Disable max-width cap for wide operational views. */
  fullWidth?: boolean
  children: ReactNode
}

export function AppShell({
  role,
  staffName,
  staffInitials,
  academicSession,
  breadcrumbs,
  onSignOut,
  signingOut = false,
  fullWidth = false,
  children,
}: AppShellProps) {
  const pathname = usePathname() ?? '/'
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement | null>(null)

  const handleCloseMobile = useCallback(() => {
    setMobileNavOpen(false)
  }, [])

  const handleOpenMobile = useCallback(() => {
    setMobileNavOpen(true)
  }, [])

  // Close mobile drawer when route changes
  useEffect(() => {
    setMobileNavOpen(false)
  }, [pathname])

  return (
    <div className="amb-shell">
      <a href="#main-content" className="amb-skip-link">
        Skip to main content
      </a>

      <Sidebar
        pathname={pathname}
        role={role}
        academicSession={academicSession}
        mobileOpen={mobileNavOpen}
        onCloseMobile={handleCloseMobile}
        returnFocusRef={menuButtonRef}
      />

      <div className="amb-shell-main">
        <TopBar
          breadcrumbs={breadcrumbs}
          role={role}
          staffName={staffName}
          staffInitials={staffInitials}
          onOpenMobileNav={handleOpenMobile}
          mobileNavOpen={mobileNavOpen}
          menuButtonRef={menuButtonRef}
          onSignOut={onSignOut}
          signingOut={signingOut}
        />

        <main
          id="main-content"
          className={fullWidth ? 'amb-content amb-content--full' : 'amb-content'}
        >
          {children}
        </main>
      </div>
    </div>
  )
}
