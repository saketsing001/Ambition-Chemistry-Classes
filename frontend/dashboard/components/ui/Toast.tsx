'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { AlertCircleIcon, CheckCircleIcon, InfoIcon, XIcon } from './Icons'

export type ToastTone = 'info' | 'success' | 'warning' | 'error'

export interface ToastInput {
  title: string
  description?: string
  tone?: ToastTone
  durationMs?: number
}

interface ToastItem extends ToastInput {
  id: number
  tone: ToastTone
}

export interface ToastContextValue {
  notify: (input: ToastInput) => number
  dismiss: (id: number) => void
  clearAll: () => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

function ToastIcon({ tone }: { tone: ToastTone }) {
  switch (tone) {
    case 'success':
      return <CheckCircleIcon size={18} />
    case 'error':
    case 'warning':
      return <AlertCircleIcon size={18} />
    default:
      return <InfoIcon size={18} />
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextIdRef = useRef(1)
  const timersRef = useRef<Map<number, number>>(new Map())

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id)
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timersRef.current.delete(id)
    }
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const clearAll = useCallback(() => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer))
    timersRef.current.clear()
    setToasts([])
  }, [])

  const notify = useCallback(
    (input: ToastInput) => {
      const id = nextIdRef.current++
      const tone = input.tone ?? 'info'
      const durationMs = input.durationMs ?? (tone === 'error' ? 7000 : 4500)

      setToasts((prev) => [...prev.slice(-4), { ...input, id, tone }])

      if (durationMs > 0) {
        const timer = window.setTimeout(() => {
          dismiss(id)
        }, durationMs)
        timersRef.current.set(id, timer)
      }
      return id
    },
    [dismiss],
  )

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
      timers.clear()
    }
  }, [])

  const value = useMemo<ToastContextValue>(
    () => ({ notify, dismiss, clearAll }),
    [notify, dismiss, clearAll],
  )

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="amb-toast-region"
        role="region"
        aria-label="Notifications"
        aria-live="polite"
        aria-relevant="additions"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`amb-toast amb-toast--${toast.tone}`}
            role={toast.tone === 'error' ? 'alert' : 'status'}
          >
            <span className="amb-toast-icon" aria-hidden="true">
              <ToastIcon tone={toast.tone} />
            </span>
            <div className="amb-toast-copy">
              <div className="amb-toast-title">{toast.title}</div>
              {toast.description ? (
                <div className="amb-toast-description">{toast.description}</div>
              ) : null}
            </div>
            <button
              type="button"
              className="amb-toast-close"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
            >
              <XIcon size={15} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider')
  }
  return ctx
}
