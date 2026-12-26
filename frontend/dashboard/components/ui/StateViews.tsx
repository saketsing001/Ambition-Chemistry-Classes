import type { CSSProperties, ReactNode } from 'react'
import { Button } from './Button'
import { IconTile } from './Card'
import { AlertCircleIcon, InfoIcon, LockIcon, RefreshIcon } from './Icons'

export interface LoadingSkeletonProps {
  lines?: number
  height?: number
  className?: string
  style?: CSSProperties
}

export function LoadingSkeleton({
  lines = 3,
  height = 16,
  className,
  style,
}: LoadingSkeletonProps) {
  return (
    <div
      className={className}
      role="status"
      aria-busy="true"
      aria-label="Loading content"
      style={{ display: 'flex', flexDirection: 'column', gap: 10, ...style }}
    >
      {Array.from({ length: lines }).map((_, idx) => (
        <div
          key={idx}
          className="amb-skeleton"
          style={{
            height,
            width: idx === lines - 1 && lines > 1 ? '68%' : '100%',
          }}
        />
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  )
}

export interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  compact?: boolean
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
}: EmptyStateProps) {
  return (
    <div className={compact ? 'amb-state amb-state--compact' : 'amb-state'}>
      <IconTile tone="neutral" size={compact ? 'md' : 'lg'}>
        {icon ?? <InfoIcon size={22} />}
      </IconTile>
      <div className="amb-state-title">{title}</div>
      {description ? <p className="amb-state-description">{description}</p> : null}
      {action ? <div className="amb-state-action">{action}</div> : null}
    </div>
  )
}

export interface ErrorStateProps {
  title?: string
  description?: string
  onRetry?: () => void
  retryLabel?: string
  retrying?: boolean
  compact?: boolean
}

export function ErrorState({
  title = 'Unable to load this section',
  description = 'Please check your connection and try again.',
  onRetry,
  retryLabel = 'Try again',
  retrying = false,
  compact = false,
}: ErrorStateProps) {
  return (
    <div
      className={compact ? 'amb-state amb-state--compact' : 'amb-state'}
      role="alert"
    >
      <IconTile tone="error" size={compact ? 'md' : 'lg'}>
        <AlertCircleIcon size={22} />
      </IconTile>
      <div className="amb-state-title">{title}</div>
      {description ? <p className="amb-state-description">{description}</p> : null}
      {onRetry ? (
        <div className="amb-state-action">
          <Button
            variant="secondary"
            size="sm"
            onClick={onRetry}
            loading={retrying}
            leftIcon={<RefreshIcon size={15} />}
          >
            {retryLabel}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

export interface AccessDeniedStateProps {
  title?: string
  description?: string
  action?: ReactNode
}

export function AccessDeniedState({
  title = 'Access denied',
  description = 'Your current role does not have permission to view this page.',
  action,
}: AccessDeniedStateProps) {
  return (
    <div className="amb-state" role="alert">
      <IconTile tone="amber" size="lg">
        <LockIcon size={22} />
      </IconTile>
      <div className="amb-state-title">{title}</div>
      <p className="amb-state-description">{description}</p>
      {action ? <div className="amb-state-action">{action}</div> : null}
    </div>
  )
}

export interface UnavailableMetricProps {
  label?: string
  reason?: string
}

export function UnavailableMetric({
  label = 'Unavailable',
  reason,
}: UnavailableMetricProps) {
  return (
    <span className="amb-unavailable" title={reason}>
      <span>{label}</span>
    </span>
  )
}
