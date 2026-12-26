'use client'

import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { BrandMark } from '../ui/BrandMark'
import {
  AnnouncementsIcon,
  AttendanceIcon,
  BatchesIcon,
  OverviewIcon,
  ProgressIcon,
  StudentsIcon,
  XIcon,
} from '../ui/Icons'
import { getVisibleNavItems, isNavItemActive } from './nav'
import type { NavIconKey, StaffRole } from './nav'

function NavIcon({ name }: { name: NavIconKey }) {
  switch (name) {
    case 'overview':
      return <OverviewIcon size={19} />
    case 'batches':
      return <BatchesIcon size={19} />
    case 'students':
      return <StudentsIcon size={19} />
    case 'attendance':
      return <AttendanceIcon size={19} />
    case 'progress':
      return <ProgressIcon size={19} />
    case 'announcements':
      return <AnnouncementsIcon size={19} />
  }
}

export interface SidebarProps {
  pathname: string
  role?: StaffRole | null
  /** Optional academic session string from a reliable server/config source. Hidden when empty. */
  academicSession?: string | null
  /** Controls the mobile slide-over drawer (<1024px). */
  mobileOpen: boolean
  onCloseMobile: () => void
  /** Ref to the mobile menu toggle button so focus restores cleanly on close. */
  returnFocusRef?: { current: HTMLButtonElement | null }
}

export function Sidebar({
  pathname,
  role,
  academicSession,
  mobileOpen,
  onCloseMobile,
  returnFocusRef,
}: SidebarProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const wasOpenRef = useRef(false)
  const visibleItems = getVisibleNavItems(role)
  const trimmedSession = academicSession?.trim() || null

  useEffect(() => {
    if (mobileOpen) {
      wasOpenRef.current = true
      const timer = window.setTimeout(() => {
        closeButtonRef.current?.focus()
      }, 0)

      function handleKeyDown(event: KeyboardEvent) {
        if (event.key === 'Escape') {
          event.preventDefault()
          onCloseMobile()
        }
      }

      const previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      document.addEventListener('keydown', handleKeyDown)

      return () => {
        window.clearTimeout(timer)
        document.body.style.overflow = previousOverflow
        document.removeEventListener('keydown', handleKeyDown)
      }
    }

    if (wasOpenRef.current) {
      wasOpenRef.current = false
      returnFocusRef?.current?.focus?.()
    }
    return undefined
  }, [mobileOpen, onCloseMobile, returnFocusRef])

  return (
    <>
      <div
        className={
          mobileOpen
            ? 'amb-sidebar-backdrop amb-sidebar-backdrop--open'
            : 'amb-sidebar-backdrop'
        }
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        id="amb-sidebar-nav"
        className={mobileOpen ? 'amb-sidebar amb-sidebar--open' : 'amb-sidebar'}
        aria-label="Primary navigation"
      >
        <div className="amb-sidebar-header">
          <BrandMark size="md" href="/" />
          <button
            ref={closeButtonRef}
            type="button"
            className="amb-sidebar-close"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
          >
            <XIcon size={18} />
          </button>
        </div>

        <div className="amb-sidebar-eyebrow">Workspace</div>
        <nav aria-label="Workspace sections">
          <ul className="amb-nav-list">
            {visibleItems.map((item) => {
              const active = isNavItemActive(item, pathname)
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    className={
                      active
                        ? 'amb-nav-link amb-nav-link--active'
                        : 'amb-nav-link'
                    }
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      if (mobileOpen) onCloseMobile()
                    }}
                  >
                    <span className="amb-nav-icon" aria-hidden="true">
                      <NavIcon name={item.icon} />
                    </span>
                    <span>{item.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        {trimmedSession ? (
          <div className="amb-sidebar-footer">
            <div className="amb-session-chip">
              <div className="amb-session-chip-value">{trimmedSession}</div>
              <div className="amb-session-chip-label">Academic session</div>
            </div>
          </div>
        ) : null}
      </aside>
    </>
  )
}
