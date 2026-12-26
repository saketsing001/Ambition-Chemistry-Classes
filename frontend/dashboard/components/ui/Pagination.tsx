import { Button } from './Button'
import { ChevronLeftIcon, ChevronRightIcon } from './Icons'

export interface PaginationProps {
  /** Total records reported by the server across the authorized filter scope. */
  total?: number | null
  /** Number of items currently shown on this page. */
  currentCount: number
  /** Current 1-based page number (if tracked by caller for cursor stack). */
  page?: number
  /** Whether a previous page cursor exists. */
  hasPrevious: boolean
  /** Whether a next page cursor exists. */
  hasNext: boolean
  /** Loading state to prevent rapid double navigation. */
  loading?: boolean
  /** Label for the resource noun, e.g. "students" or "announcements". */
  itemLabel?: string
  onPrevious: () => void
  onNext: () => void
}

export function Pagination({
  total,
  currentCount,
  page,
  hasPrevious,
  hasNext,
  loading = false,
  itemLabel = 'records',
  onPrevious,
  onNext,
}: PaginationProps) {
  const summaryParts: string[] = []
  summaryParts.push(`Showing ${currentCount} ${itemLabel}`)
  if (typeof total === 'number') {
    summaryParts.push(`of ${total} total`)
  }
  if (typeof page === 'number' && page > 0) {
    summaryParts.push(`· Page ${page}`)
  }

  return (
    <nav className="amb-pagination" aria-label="Pagination">
      <div className="amb-pagination-summary">{summaryParts.join(' ')}</div>
      <div className="amb-pagination-controls">
        <Button
          variant="secondary"
          size="sm"
          onClick={onPrevious}
          disabled={!hasPrevious || loading}
          leftIcon={<ChevronLeftIcon size={16} />}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={onNext}
          disabled={!hasNext || loading}
          rightIcon={<ChevronRightIcon size={16} />}
        >
          Next
        </Button>
      </div>
    </nav>
  )
}
