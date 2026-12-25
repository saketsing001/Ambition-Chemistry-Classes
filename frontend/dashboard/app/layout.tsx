import type { ReactNode } from 'react'

export const metadata = { title: 'Ambition Chemistry Classes · Staff' }

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body style={{ margin: 0, background: '#FAF9F6', color: '#19243D', fontFamily: 'system-ui' }}>{children}</body></html>
}
