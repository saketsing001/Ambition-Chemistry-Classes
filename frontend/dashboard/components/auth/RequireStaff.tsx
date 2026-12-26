'use client'

import { useEffect, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { safeNextPath } from '../../lib/format'
import { useSession } from '../../lib/session'
import type { StaffRole } from '../../lib/types'

export interface RequireStaffProps {
  children: ReactNode
  allowedRoles?: readonly StaffRole[]
}

const DEFAULT_STAFF_ROLES: readonly StaffRole[] = ['ADMIN', 'TEACHER']

function AuthLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '16px',
        background: 'var(--bg-canvas, #F4F6FB)',
        color: 'var(--text-secondary, #667085)',
        fontFamily: 'var(--font-manrope), system-ui, sans-serif',
        padding: '24px',
      }}
    >
      <div
        aria-hidden="true"
        style={{
          width: '40px',
          height: '40px',
          borderRadius: '12px',
          background: 'var(--brand-primary, #3457D5)',
          color: '#FFFFFF',
          display: 'grid',
          placeItems: 'center',
          fontWeight: 700,
          fontSize: '20px',
          letterSpacing: '-0.03em',
        }}
      >
        A
      </div>
      <div
        aria-hidden="true"
        style={{
          width: '220px',
          height: '10px',
          borderRadius: '999px',
          background: 'var(--border-default, #E4E7EC)',
        }}
      />
      <span style={{ fontSize: '14px', fontWeight: 500 }}>Verifying staff session…</span>
    </div>
  )
}

function AccessDeniedPanel({
  title,
  message,
  onSignOut,
  isSigningOut,
  showBackHome,
}: {
  title: string
  message: string
  onSignOut: () => void
  isSigningOut: boolean
  showBackHome?: boolean
}) {
  const router = useRouter()
  return (
    <main
      role="alert"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-canvas, #F4F6FB)',
        padding: '24px',
        fontFamily: 'var(--font-manrope), system-ui, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '460px',
          background: 'var(--bg-surface, #FFFFFF)',
          border: '1px solid var(--border-default, #E4E7EC)',
          borderRadius: '20px',
          padding: '32px',
        }}
      >
        <div
          aria-hidden="true"
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '12px',
            background: 'var(--bg-error, #FBE8E8)',
            color: '#963737',
            display: 'grid',
            placeItems: 'center',
            marginBottom: '16px',
            fontWeight: 700,
            fontSize: '18px',
          }}
        >
          !
        </div>
        <h1
          style={{
            margin: '0 0 8px',
            fontSize: '22px',
            lineHeight: '30px',
            fontWeight: 700,
            color: 'var(--text-primary, #19243D)',
          }}
        >
          {title}
        </h1>
        <p
          style={{
            margin: '0 0 24px',
            fontSize: '14px',
            lineHeight: '21px',
            color: 'var(--text-secondary, #667085)',
          }}
        >
          {message}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
          {showBackHome ? (
            <button
              type="button"
              onClick={() => router.push('/')}
              style={{
                height: '44px',
                padding: '0 18px',
                borderRadius: '12px',
                border: 'none',
                background: 'var(--brand-primary, #3457D5)',
                color: '#FFFFFF',
                fontSize: '14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Back to overview
            </button>
          ) : null}
          <button
            type="button"
            disabled={isSigningOut}
            onClick={onSignOut}
            style={{
              height: '44px',
              padding: '0 18px',
              borderRadius: '12px',
              border: '1px solid var(--border-default, #E4E7EC)',
              background: 'var(--bg-surface, #FFFFFF)',
              color: 'var(--text-primary, #19243D)',
              fontSize: '14px',
              fontWeight: 600,
              cursor: isSigningOut ? 'not-allowed' : 'pointer',
            }}
          >
            {isSigningOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </div>
    </main>
  )
}

function SessionErrorPanel({ onRetry }: { onRetry: () => void }) {
  return (
    <main
      role="alert"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-canvas, #F4F6FB)',
        padding: '24px',
        fontFamily: 'var(--font-manrope), system-ui, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '460px',
          background: 'var(--bg-surface, #FFFFFF)',
          border: '1px solid var(--border-default, #E4E7EC)',
          borderRadius: '20px',
          padding: '32px',
        }}
      >
        <h1
          style={{
            margin: '0 0 8px',
            fontSize: '20px',
            fontWeight: 700,
            color: 'var(--text-primary, #19243D)',
          }}
        >
          Unable to verify session
        </h1>
        <p
          style={{
            margin: '0 0 24px',
            fontSize: '14px',
            lineHeight: '21px',
            color: 'var(--text-secondary, #667085)',
          }}
        >
          We could not reach the server to check your sign-in status. Try again in a moment.
        </p>
        <button
          type="button"
          onClick={onRetry}
          style={{
            height: '44px',
            padding: '0 18px',
            borderRadius: '12px',
            border: 'none',
            background: 'var(--brand-primary, #3457D5)',
            color: '#FFFFFF',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Retry
        </button>
        <a href="/login" style={{ marginLeft: '16px' }}>Go to sign in</a>
      </div>
    </main>
  )
}

function LogoutRecoveryPanel({
  message,
  onRetry,
  onSignIn,
  isSigningOut,
}: {
  message: string
  onRetry: () => void
  onSignIn: () => void
  isSigningOut: boolean
}) {
  return (
    <main
      role="alert"
      aria-live="assertive"
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--bg-canvas, #F4F6FB)',
        padding: '24px',
        fontFamily: 'var(--font-manrope), system-ui, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '480px',
          background: 'var(--bg-surface, #FFFFFF)',
          border: '1px solid var(--border-default, #E4E7EC)',
          borderRadius: '20px',
          padding: '32px',
        }}
      >
        <div
          aria-hidden="true"
          style={{
            width: '44px',
            height: '44px',
            borderRadius: '12px',
            background: 'var(--bg-error, #FBE8E8)',
            color: '#963737',
            display: 'grid',
            placeItems: 'center',
            marginBottom: '16px',
            fontWeight: 700,
            fontSize: '18px',
          }}
        >
          !
        </div>
        <h1
          style={{
            margin: '0 0 8px',
            fontSize: '22px',
            lineHeight: '30px',
            fontWeight: 700,
            color: 'var(--text-primary, #19243D)',
          }}
        >
          Could not confirm sign-out
        </h1>
        <p
          style={{
            margin: '0 0 24px',
            fontSize: '14px',
            lineHeight: '21px',
            color: 'var(--text-secondary, #667085)',
          }}
        >
          {message}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
          <button
            type="button"
            disabled={isSigningOut}
            onClick={onRetry}
            style={{
              height: '44px',
              padding: '0 18px',
              borderRadius: '12px',
              border: 'none',
              background: 'var(--brand-primary, #3457D5)',
              color: '#FFFFFF',
              fontSize: '14px',
              fontWeight: 600,
              cursor: isSigningOut ? 'not-allowed' : 'pointer',
            }}
          >
            {isSigningOut ? 'Retrying sign-out…' : 'Retry sign-out'}
          </button>
          <button
            type="button"
            disabled={isSigningOut}
            onClick={onSignIn}
            style={{
              height: '44px',
              padding: '0 18px',
              borderRadius: '12px',
              border: '1px solid var(--border-default, #E4E7EC)',
              background: 'var(--bg-surface, #FFFFFF)',
              color: 'var(--text-primary, #19243D)',
              fontSize: '14px',
              fontWeight: 600,
              cursor: isSigningOut ? 'not-allowed' : 'pointer',
            }}
          >
            Sign in again
          </button>
        </div>
      </div>
    </main>
  )
}

export function RequireStaff({ children, allowedRoles = DEFAULT_STAFF_ROLES }: RequireStaffProps) {
  const {
    isLoading,
    isAuthenticated,
    isStaff,
    role,
    error,
    logoutError,
    hasSignedOut,
    refetchSession,
    signOut,
    retryLogout,
    clearLogoutError,
    isSigningOut,
  } = useSession()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    if (!isLoading && !error && !logoutError && !isSigningOut && !isAuthenticated) {
      if (hasSignedOut) {
        router.replace('/login')
        return
      }
      const search = typeof window !== 'undefined' ? window.location.search : ''
      const currentLocation = safeNextPath(`${pathname}${search}`, '/')
      const next = encodeURIComponent(currentLocation)
      router.replace(`/login?next=${next}`)
    }
  }, [isLoading, error, logoutError, hasSignedOut, isSigningOut, isAuthenticated, pathname, router])

  if (logoutError) {
    return (
      <LogoutRecoveryPanel
        message={logoutError}
        onRetry={() => void retryLogout()}
        onSignIn={() => {
          clearLogoutError()
          router.replace('/login')
        }}
        isSigningOut={isSigningOut}
      />
    )
  }

  if (isLoading) {
    return <AuthLoadingSkeleton />
  }

  if (error) {
    return <SessionErrorPanel onRetry={() => void refetchSession()} />
  }

  if (!isAuthenticated) {
    return <AuthLoadingSkeleton />
  }

  if (!isStaff || !role) {
    return (
      <AccessDeniedPanel
        title="Staff access required"
        message="This workspace is only for authorized Admin and Teacher accounts. Students and guardians should use the Ambition mobile app."
        onSignOut={() => void signOut()}
        isSigningOut={isSigningOut}
      />
    )
  }

  if (!allowedRoles.includes(role)) {
    return (
      <AccessDeniedPanel
        title="Access denied"
        message="Your current staff role does not have permission to view this page. Contact an administrator if you need access."
        onSignOut={() => void signOut()}
        isSigningOut={isSigningOut}
        showBackHome
      />
    )
  }

  return <>{children}</>
}
