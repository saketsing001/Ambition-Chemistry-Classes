import type { HTMLAttributes, ReactNode } from 'react'

export type BadgeTone = 'blue' | 'sage' | 'amber' | 'error' | 'violet' | 'neutral' | 'outline'

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone
  size?: 'sm' | 'md'
  dot?: boolean
  children: ReactNode
}

export function Badge({
  tone = 'neutral',
  size = 'md',
  dot = false,
  className,
  children,
  ...rest
}: BadgeProps) {
  const classes = [
    'amb-badge',
    `amb-badge--${tone}`,
    size === 'sm' ? 'amb-badge--sm' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <span className={classes} {...rest}>
      {dot ? <span className="amb-badge-dot" aria-hidden="true" /> : null}
      {children}
    </span>
  )
}
