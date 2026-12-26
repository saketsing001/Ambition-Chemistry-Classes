import type { HTMLAttributes, ReactNode } from 'react'

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg'
  interactive?: boolean
  children: ReactNode
}

export function Card({
  padding = 'md',
  interactive = false,
  className,
  children,
  ...rest
}: CardProps) {
  const classes = [
    'amb-card',
    padding !== 'none' ? `amb-card--padded-${padding}` : '',
    interactive ? 'amb-card--interactive' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={classes} {...rest}>
      {children}
    </div>
  )
}

export interface CardHeaderProps {
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  className?: string
}

export function CardHeader({ title, subtitle, action, className }: CardHeaderProps) {
  return (
    <div className={className ? `amb-card-header ${className}` : 'amb-card-header'}>
      <div>
        <h2 className="amb-card-title">{title}</h2>
        {subtitle ? <p className="amb-card-subtitle">{subtitle}</p> : null}
      </div>
      {action ? <div className="amb-card-action">{action}</div> : null}
    </div>
  )
}

export type IconTileTone = 'blue' | 'violet' | 'sage' | 'amber' | 'error' | 'neutral'

export interface IconTileProps {
  tone?: IconTileTone
  size?: 'sm' | 'md' | 'lg'
  className?: string
  children: ReactNode
}

export function IconTile({
  tone = 'blue',
  size = 'md',
  className,
  children,
}: IconTileProps) {
  const classes = [
    'amb-icon-tile',
    size !== 'md' ? `amb-icon-tile--${size}` : '',
    `amb-icon-tile--${tone}`,
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <span className={classes} aria-hidden="true">
      {children}
    </span>
  )
}

export interface KpiCardProps {
  label: string
  value: string | number | null | undefined
  meta?: string
  icon: ReactNode
  tone?: IconTileTone
  unavailableLabel?: string
}

export function KpiCard({
  label,
  value,
  meta,
  icon,
  tone = 'blue',
  unavailableLabel = 'Unavailable',
}: KpiCardProps) {
  const isUnavailable = value === null || value === undefined || value === ''

  return (
    <div className="amb-kpi-card">
      <IconTile tone={tone}>{icon}</IconTile>
      <div className="amb-kpi-copy">
        <div className="amb-kpi-label">{label}</div>
        {isUnavailable ? (
          <div className="amb-kpi-value amb-kpi-value--unavailable">
            {unavailableLabel}
          </div>
        ) : (
          <div className="amb-kpi-value">{value}</div>
        )}
        {meta ? <div className="amb-kpi-meta">{meta}</div> : null}
      </div>
    </div>
  )
}
