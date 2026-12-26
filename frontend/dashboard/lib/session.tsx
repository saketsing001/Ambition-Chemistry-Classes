'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useRouter } from 'next/navigation'
import { QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getCurrentSession,
  isApiError,
  logoutSession,
  setUnauthorizedHandler,
} from './api'
import { formatInitials, safeNextPath } from './format'
import { makeQueryClient } from './query-client'
import { queryKeys } from './query-keys'
import { SessionRequestTimeoutError, withSessionRequestTimeout } from './session-request'
import type { Role, SessionResponse, SessionScope, StaffRole, StaffUser } from './types'

export function isStaffRole(role: Role | null | undefined): role is StaffRole {
  return role === 'ADMIN' || role === 'TEACHER'
}

const LOGOUT_FAILED_MESSAGE =
  'Could not reach the server to revoke your session. Local data has been cleared — retry sign-out or close this tab.'

interface SessionContextValue {
  session: SessionResponse | null
  user: StaffUser | null
  role: StaffRole | null
  rawRole: Role | null
  sessionScope: SessionScope | null
  isLoading: boolean
  isAuthenticated: boolean
  isStaff: boolean
  isAdmin: boolean
  isTeacher: boolean
  error: unknown
  logoutError: string | null
  hasSignedOut: boolean
  refetchSession: () => Promise<SessionResponse | null>
  setDisplayName: (name: string | null) => void
  signOut: () => Promise<void>
  retryLogout: () => Promise<void>
  clearLogoutError: () => void
  isSigningOut: boolean
}

const SessionContext = createContext<SessionContextValue | null>(null)

function roleLabel(role: StaffRole): string {
  return role === 'ADMIN' ? 'Admin' : 'Teacher'
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const lastIdentityRef = useRef<string | null>(null)
  const isLoggingOutRef = useRef(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [hasSignedOut, setHasSignedOut] = useState(false)
  const [resolvedName, setResolvedName] = useState<{ scopeKey: string; name: string | null } | null>(
    null,
  )

  const sessionQuery = useQuery({
    queryKey: queryKeys.session.current(),
    queryFn: async ({ signal }): Promise<SessionResponse | null> => {
      try {
        return await withSessionRequestTimeout(
          timeoutSignal => getCurrentSession({ signal: timeoutSignal }),
          signal,
        )
      } catch (err) {
        if (isApiError(err) && err.isUnauthorized) {
          return null
        }
        throw err
      }
    },
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: (failureCount, err) => {
      if (failureCount >= 1) return false
      if (err instanceof SessionRequestTimeoutError) return false
      if (isApiError(err) && (err.isUnauthorized || err.isForbidden)) return false
      return true
    },
    refetchOnWindowFocus: false,
  })

  const clearLocalPrivateData = useCallback(async () => {
    lastIdentityRef.current = null
    setResolvedName(null)
    await queryClient.cancelQueries()
    queryClient.removeQueries({ predicate: query => query.queryKey[0] !== 'auth' })
    queryClient.setQueryData(queryKeys.session.current(), null)
  }, [queryClient])

  const clearPrivateState = useCallback(
    async (options?: { redirectToLogin?: boolean }) => {
      await clearLocalPrivateData()
      if (options?.redirectToLogin && typeof window !== 'undefined' && !isLoggingOutRef.current) {
        const currentPath = safeNextPath(`${window.location.pathname}${window.location.search}`, '/')
        if (!window.location.pathname.startsWith('/login')) {
          const encoded = encodeURIComponent(currentPath)
          router.replace(`/login?next=${encoded}`)
        }
      }
    },
    [clearLocalPrivateData, router],
  )

  // Global 401 handler: cancels all in-flight queries, wipes private caches, redirects to /login.
  // 403/404 never reach this handler so scoped denials keep the session intact.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void clearPrivateState({ redirectToLogin: true })
    })
    return () => {
      setUnauthorizedHandler(null)
    }
  }, [clearPrivateState])

  // Clear ALL private caches on account change, role change, or session disappearance.
  const rawSession = sessionQuery.data ?? null
  const identityKey = rawSession ? `${rawSession.accountId}:${rawSession.role}` : null

  useEffect(() => {
    const previous = lastIdentityRef.current
    if (previous && previous !== identityKey) {
      void queryClient.cancelQueries()
      queryClient.removeQueries({ predicate: query => query.queryKey[0] !== 'auth' })
      setResolvedName(null)
    }
    if (identityKey) {
      setLogoutError(null)
      setHasSignedOut(false)
    }
    lastIdentityRef.current = identityKey
  }, [identityKey, queryClient])

  // Proactively clear session once expiresAt passes.
  useEffect(() => {
    if (!rawSession?.expiresAt) return
    const expiresMs = Date.parse(rawSession.expiresAt)
    if (Number.isNaN(expiresMs)) return
    const delay = expiresMs - Date.now()
    if (delay <= 0) {
      void clearPrivateState({ redirectToLogin: true })
      return
    }
    // Cap timer to avoid 32-bit setTimeout overflow
    const boundedDelay = Math.min(delay + 1000, 2_147_483_647)
    const timer = window.setTimeout(() => {
      void sessionQuery.refetch()
    }, boundedDelay)
    return () => window.clearTimeout(timer)
  }, [rawSession?.expiresAt, clearPrivateState, sessionQuery])

  const logoutMutation = useMutation({
    mutationFn: async () => {
      isLoggingOutRef.current = true
      // Always cancel in-flight requests and wipe private client caches immediately.
      await clearLocalPrivateData()
      try {
        await logoutSession()
      } catch (err) {
        // Treat already-expired/revoked 401 session as successfully signed out.
        if (isApiError(err) && err.isUnauthorized) return
        throw err
      }
    },
    onSuccess: () => {
      isLoggingOutRef.current = false
      setLogoutError(null)
      setHasSignedOut(true)
      queryClient.clear()
      queryClient.setQueryData(queryKeys.session.current(), null)
      router.replace('/login')
    },
    onError: () => {
      isLoggingOutRef.current = false
      // Do NOT pretend server logout succeeded and do NOT redirect silently to /login.
      // Local private data is already cleared; surface explicit retry recovery UI.
      setLogoutError(LOGOUT_FAILED_MESSAGE)
    },
  })

  const role: StaffRole | null = isStaffRole(rawSession?.role) ? rawSession.role : null
  const sessionScope: SessionScope | null = useMemo(
    () => (rawSession && role ? { accountId: rawSession.accountId, role } : null),
    [rawSession, role],
  )

  const currentScopeKey = sessionScope ? `${sessionScope.accountId}:${sessionScope.role}` : null

  const setDisplayName = useCallback(
    (name: string | null) => {
      if (!currentScopeKey) return
      const trimmed = name?.trim() || null
      setResolvedName(prev =>
        prev?.scopeKey === currentScopeKey && prev.name === trimmed
          ? prev
          : { scopeKey: currentScopeKey, name: trimmed },
      )
    },
    [currentScopeKey],
  )

  const refetchSession = useCallback(async () => {
    const result = await sessionQuery.refetch()
    return result.data ?? null
  }, [sessionQuery])

  const signOut = useCallback(async () => {
    if (logoutMutation.isPending) return
    await logoutMutation.mutateAsync().catch(() => {
      // Handled explicitly via logoutError recovery UI in onError.
    })
  }, [logoutMutation])

  const retryLogout = useCallback(async () => {
    await signOut()
  }, [signOut])

  const clearLogoutError = useCallback(() => {
    setLogoutError(null)
  }, [])

  const user: StaffUser | null = useMemo(() => {
    if (!rawSession || !role) return null
    const sessionName = typeof rawSession.name === 'string' && rawSession.name.trim()
      ? rawSession.name.trim()
      : null
    const overviewName =
      resolvedName && resolvedName.scopeKey === currentScopeKey ? resolvedName.name : null
    const effectiveName = sessionName ?? overviewName
    const fallback = roleLabel(role)
    const displayName = effectiveName ?? fallback
    return {
      accountId: rawSession.accountId,
      role,
      expiresAt: rawSession.expiresAt,
      name: effectiveName,
      email: typeof rawSession.email === 'string' && rawSession.email.trim()
        ? rawSession.email.trim()
        : null,
      displayName,
      initials: formatInitials(effectiveName, fallback[0]),
    }
  }, [rawSession, role, resolvedName, currentScopeKey])

  const value = useMemo<SessionContextValue>(
    () => ({
      session: rawSession,
      user,
      role,
      rawRole: rawSession?.role ?? null,
      sessionScope,
      isLoading: sessionQuery.isLoading,
      isAuthenticated: Boolean(rawSession),
      isStaff: Boolean(role),
      isAdmin: role === 'ADMIN',
      isTeacher: role === 'TEACHER',
      error: sessionQuery.error ?? null,
      logoutError,
      hasSignedOut,
      refetchSession,
      setDisplayName,
      signOut,
      retryLogout,
      clearLogoutError,
      isSigningOut: logoutMutation.isPending,
    }),
    [
      rawSession,
      user,
      role,
      sessionScope,
      sessionQuery.isLoading,
      sessionQuery.error,
      logoutError,
      hasSignedOut,
      refetchSession,
      setDisplayName,
      signOut,
      retryLogout,
      clearLogoutError,
      logoutMutation.isPending,
    ],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext)
  if (!ctx) {
    throw new Error('useSession must be used inside <SessionProvider>.')
  }
  return ctx
}

export function useSessionScope(): SessionScope {
  const { sessionScope } = useSession()
  if (!sessionScope) {
    throw new Error('useSessionScope requires an authenticated staff session.')
  }
  return sessionScope
}

export function useLogout() {
  const { signOut, retryLogout, clearLogoutError, logoutError, isSigningOut } = useSession()
  return { signOut, retryLogout, clearLogoutError, logoutError, isSigningOut }
}

// Convenience wrapper that isolates one TanStack QueryClient per browser mount (safe for SSR).
export function QuerySessionProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => makeQueryClient())
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  )
}
