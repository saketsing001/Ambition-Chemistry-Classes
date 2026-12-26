import Link from 'next/link'
import { ChevronRightIcon } from '../ui/Icons'

export interface BreadcrumbItem {
  label: string
  href?: string
}

export interface BreadcrumbsProps {
  items: BreadcrumbItem[]
}

export function Breadcrumbs({ items }: BreadcrumbsProps) {
  if (items.length === 0) return null

  return (
    <nav aria-label="Breadcrumb">
      <ol className="amb-breadcrumbs">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1
          return (
            <li key={`${item.label}-${idx}`} className="amb-breadcrumb-item">
              {idx > 0 ? (
                <span className="amb-breadcrumb-sep" aria-hidden="true">
                  <ChevronRightIcon size={14} />
                </span>
              ) : null}
              {!isLast && item.href ? (
                <Link href={item.href} className="amb-breadcrumb-link">
                  {item.label}
                </Link>
              ) : (
                <span
                  className="amb-breadcrumb-current"
                  aria-current={isLast ? 'page' : undefined}
                >
                  {item.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
