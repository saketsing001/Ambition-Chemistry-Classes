import { Suspense } from 'react'
import { LoginView } from '../../components/auth'

export const metadata = {
  title: 'Staff Sign In · Ambition Chemistry Classes',
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          aria-live="polite"
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            background: 'var(--bg-canvas, #F4F6FB)',
            color: 'var(--text-secondary, #667085)',
            fontSize: '14px',
          }}
        >
          Loading sign-in…
        </div>
      }
    >
      <LoginView />
    </Suspense>
  )
}
