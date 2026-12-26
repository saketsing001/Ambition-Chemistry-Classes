'use client'

import { useId, useRef } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

export interface TabItem {
  id: string
  label: string
  count?: number
  disabled?: boolean
}

export interface TabsProps {
  items: TabItem[]
  activeId: string
  onChange: (id: string) => void
  ariaLabel?: string
  className?: string
  children?: ReactNode
}

export function Tabs({
  items,
  activeId,
  onChange,
  ariaLabel = 'Sections',
  className,
  children,
}: TabsProps) {
  const baseId = useId()
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([])

  function focusIndex(nextIndex: number) {
    const target = items[nextIndex]
    if (!target || target.disabled) return
    onChange(target.id)
    btnRefs.current[nextIndex]?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    const enabledIndexes = items
      .map((item, idx) => (item.disabled ? -1 : idx))
      .filter((idx) => idx !== -1)
    if (enabledIndexes.length === 0) return

    const pos = enabledIndexes.indexOf(currentIndex)
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      focusIndex(enabledIndexes[(pos + 1) % enabledIndexes.length])
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      focusIndex(enabledIndexes[(pos - 1 + enabledIndexes.length) % enabledIndexes.length])
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusIndex(enabledIndexes[0])
    } else if (event.key === 'End') {
      event.preventDefault()
      focusIndex(enabledIndexes[enabledIndexes.length - 1])
    }
  }

  return (
    <div className={className}>
      <div className="amb-tabs-list" role="tablist" aria-label={ariaLabel}>
        {items.map((item, idx) => {
          const isSelected = item.id === activeId
          return (
            <button
              key={item.id}
              ref={(el) => {
                btnRefs.current[idx] = el
              }}
              id={`${baseId}-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${item.id}`}
              tabIndex={isSelected ? 0 : -1}
              disabled={item.disabled}
              className="amb-tab"
              onClick={() => onChange(item.id)}
              onKeyDown={(event) => handleKeyDown(event, idx)}
            >
              <span>{item.label}</span>
              {typeof item.count === 'number' ? (
                <span className="amb-tab-count">{item.count}</span>
              ) : null}
            </button>
          )
        })}
      </div>
      {children ? (
        <div
          id={`${baseId}-panel-${activeId}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${activeId}`}
          className="amb-tabpanel"
        >
          {children}
        </div>
      ) : null}
    </div>
  )
}
