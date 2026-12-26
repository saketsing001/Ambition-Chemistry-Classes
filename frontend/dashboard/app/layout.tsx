import { Manrope } from 'next/font/google'
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { ToastProvider } from '../components/ui/Toast'
import { QuerySessionProvider } from '../lib/session'
import './globals.css'

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-manrope',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Ambition Chemistry Classes · Staff',
  description: 'Admin and Teacher workspace for Ambition Chemistry Classes.',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={manrope.variable}>
      <body>
        <QuerySessionProvider>
          <ToastProvider>{children}</ToastProvider>
        </QuerySessionProvider>
      </body>
    </html>
  )
}
