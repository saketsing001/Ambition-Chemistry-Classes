import { QueryClientProvider } from '@tanstack/react-query'
import { createSessionClient } from './queryClient'
import { useEffect, useState, type ReactNode } from 'react'

// A new authenticated session gets a fresh in-memory cache. Tokens never enter query keys.
export function SessionQueries({ token, children }: { token?: string; children: ReactNode }) {
  const [scope, setScope] = useState({ token, id: 0 })
  if (scope.token !== token) {
    setScope({ token, id: scope.id + 1 })
    return null
  }
  return <Cache key={scope.id}>{children}</Cache>
}

function Cache({ children }: { children: ReactNode }) {
  const [client] = useState(createSessionClient)
  useEffect(() => () => client.clear(), [client])
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}
