import { QueryClient } from '@tanstack/react-query'

export function createSessionClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, networkMode: 'always' },
      mutations: { retry: false, gcTime: 0, networkMode: 'always' },
    },
  })
}

export function refreshAttendance(client: QueryClient) {
  return Promise.all(['attendance', 'progress', 'home'].map(key =>
    client.invalidateQueries({ queryKey: [key] })))
}

export function refreshNotices(client: QueryClient) {
  return Promise.all(['notices', 'home'].map(key =>
    client.invalidateQueries({ queryKey: [key] })))
}

export function refreshCoursework(client: QueryClient) {
  return Promise.all(['assignments', 'assignment', 'materials', 'progress', 'home'].map(key =>
    client.invalidateQueries({ queryKey: [key] })))
}
