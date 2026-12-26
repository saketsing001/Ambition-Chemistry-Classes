import Link from 'next/link'

export interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg'
  href?: string
  showSubtitle?: boolean
  className?: string
}

export function BrandMark({
  size = 'md',
  href,
  showSubtitle = true,
  className,
}: BrandMarkProps) {
  const glyphSize = size === 'lg' ? 28 : size === 'sm' ? 18 : 22

  const content = (
    <>
      <span className={`amb-brand-icon amb-brand-icon--${size}`} aria-hidden="true">
        <svg
          width={glyphSize}
          height={glyphSize}
          viewBox="0 0 28 28"
          fill="none"
        >
          <path
            d="M14 4.5 5.8 23.2h4.2l1.6-3.9h4.8l1.6 3.9h4.2L14 4.5Z"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinejoin="round"
            fill="none"
          />
          <circle cx="14" cy="14.2" r="1.7" fill="#F4C76B" />
        </svg>
      </span>
      <span className="amb-brand-text">
        <span className="amb-brand-wordmark">ambition.</span>
        {showSubtitle ? (
          <span className="amb-brand-subtitle">Chemistry Classes</span>
        ) : null}
      </span>
    </>
  )

  const classes = ['amb-brand', `amb-brand--${size}`, className].filter(Boolean).join(' ')

  if (href) {
    return (
      <Link href={href} className={classes} aria-label="Ambition Chemistry Classes home">
        {content}
      </Link>
    )
  }

  return <div className={classes}>{content}</div>
}
