export const tabs = [
  ['/home', 'Home', 'home'], ['/academics', 'Academics', 'book'],
  ['/progress', 'Progress', 'chart'], ['/fees', 'Fees', 'wallet'], ['/profile', 'Profile', 'user'],
] as const

export type Tab = typeof tabs[number][0]
export type Route = Exclude<Tab, '/fees'> | '/attendance' | '/notifications' | '/materials' | '/assignments' | '/schedule'
export type Navigate = (route: Route) => void

export const titles: Record<Route, string> = {
  '/home': 'Home', '/academics': 'Academics', '/progress': 'Progress', '/profile': 'Profile',
  '/attendance': 'Attendance', '/notifications': 'Notifications', '/materials': 'Study materials',
  '/assignments': 'Assignments', '/schedule': 'Class schedule',
}

// Tabs replace the current stack. Detail screens return to their actual caller.
export function navigate(stack: Route[], next: Route): Route[] {
  if (tabs.some(([path]) => path === next)) return [next]
  const existing = stack.indexOf(next)
  return existing < 0 ? [...stack, next] : stack.slice(0, existing + 1)
}

export function previous(stack: Route[]): Route[] {
  return stack.length > 1 ? stack.slice(0, -1) : ['/home']
}
