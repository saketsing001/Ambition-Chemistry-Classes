import type { Weekday } from '../../lib/types'
import { WEEKDAY_ORDER, WEEKDAY_SHORT } from './schedule-helpers'

interface WeekdayPickerProps {
  value: Weekday[]
  onChange: (days: Weekday[]) => void
  disabled: boolean
}

export function WeekdayPicker({ value, onChange, disabled }: WeekdayPickerProps) {
  const daily = value.length === WEEKDAY_ORDER.length
  return (
    <div className="amb-weekday-selector" role="group" aria-label="Teaching weekdays">
      {WEEKDAY_ORDER.map(day => {
        const checked = value.includes(day)
        return (
          <label
            key={day}
            className={checked ? 'amb-weekday-check amb-weekday-check--active' : 'amb-weekday-check'}
          >
            <input
              type="checkbox"
              checked={checked}
              disabled={disabled}
              onChange={() => onChange(WEEKDAY_ORDER.filter(d => d === day ? !checked : value.includes(d)))}
            />
            {WEEKDAY_SHORT[day]}
          </label>
        )
      })}
      <button
        type="button"
        className={daily ? 'amb-weekday-check amb-weekday-check--active' : 'amb-weekday-check'}
        aria-pressed={daily}
        disabled={disabled}
        onClick={() => onChange(daily ? [] : [...WEEKDAY_ORDER])}
      >
        Every day
      </button>
    </div>
  )
}
