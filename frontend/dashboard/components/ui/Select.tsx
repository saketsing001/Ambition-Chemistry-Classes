import { useId } from 'react'
import type { ReactNode, SelectHTMLAttributes } from 'react'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  helperText?: string
  error?: string | null
  options?: SelectOption[]
  placeholder?: string
  containerClassName?: string
  children?: ReactNode
}

export function Select({
  label,
  helperText,
  error,
  options,
  placeholder,
  id,
  required,
  className,
  containerClassName,
  children,
  'aria-describedby': ariaDescribedBy,
  ...rest
}: SelectProps) {
  const generatedId = useId()
  const selectId = id ?? generatedId
  const helperId = helperText ? `${selectId}-helper` : undefined
  const errorId = error ? `${selectId}-error` : undefined
  const describedBy = [ariaDescribedBy, errorId, helperId].filter(Boolean).join(' ') || undefined

  return (
    <div className={containerClassName ? `amb-field ${containerClassName}` : 'amb-field'}>
      {label ? (
        <label htmlFor={selectId} className="amb-field-label">
          <span>{label}</span>
          {required ? (
            <span className="amb-field-required" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}
      <select
        id={selectId}
        required={required}
        className={className ? `amb-select ${className}` : 'amb-select'}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      >
        {placeholder ? (
          <option value="" disabled={required}>
            {placeholder}
          </option>
        ) : null}
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))
          : children}
      </select>
      {error ? (
        <p id={errorId} className="amb-field-error" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="amb-field-helper">
          {helperText}
        </p>
      ) : null}
    </div>
  )
}
