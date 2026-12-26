import { QueryClient } from '@tanstack/react-query'
import { ApiClientError } from './api'

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 413, 422, 429])

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false
  if (error instanceof ApiClientError) {
    if (error.isNetworkError) return true
    if (NON_RETRYABLE_STATUSES.has(error.status)) return false
    return error.status >= 500
  }
  return false
}

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        retry: shouldRetryQuery,
      },
      mutations: {
        // Require explicit user retries for writes so idempotency/state are never surprised.
        retry: false,
      },
    },
  })
}
