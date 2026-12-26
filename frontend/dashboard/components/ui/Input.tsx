import { useId } from 'react'
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react'

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string
  helperText?: string
  error?: string | null
  prefixIcon?: ReactNode
  suffixIcon?: ReactNode
  containerClassName?: string
}

export function Input({
  label,
  helperText,
  error,
  prefixIcon,
  suffixIcon,
  id,
  required,
  className,
  containerClassName,
  'aria-describedby': ariaDescribedBy,
  ...rest
}: InputProps) {
  const generatedId = useId()
  const inputId = id ?? generatedId
  const helperId = helperText ? `${inputId}-helper` : undefined
  const errorId = error ? `${inputId}-error` : undefined
  const describedBy = [ariaDescribedBy, errorId, helperId].filter(Boolean).join(' ') || undefined

  const inputClasses = [
    'amb-input',
    prefixIcon ? 'amb-input--with-prefix' : '',
    suffixIcon ? 'amb-input--with-suffix' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={containerClassName ? `amb-field ${containerClassName}` : 'amb-field'}>
      {label ? (
        <label htmlFor={inputId} className="amb-field-label">
          <span>{label}</span>
          {required ? (
            <span className="amb-field-required" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}
      <div className="amb-input-wrap">
        {prefixIcon ? (
          <span className="amb-input-prefix" aria-hidden="true">
            {prefixIcon}
          </span>
        ) : null}
        <input
          id={inputId}
          required={required}
          className={inputClasses}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...rest}
        />
        {suffixIcon ? (
          <span className="amb-input-suffix" aria-hidden="true">
            {suffixIcon}
          </span>
        ) : null}
      </div>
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

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  helperText?: string
  error?: string | null
  containerClassName?: string
}

export function Textarea({
  label,
  helperText,
  error,
  id,
  required,
  className,
  containerClassName,
  'aria-describedby': ariaDescribedBy,
  ...rest
}: TextareaProps) {
  const generatedId = useId()
  const textareaId = id ?? generatedId
  const helperId = helperText ? `${textareaId}-helper` : undefined
  const errorId = error ? `${textareaId}-error` : undefined
  const describedBy = [ariaDescribedBy, errorId, helperId].filter(Boolean).join(' ') || undefined

  return (
    <div className={containerClassName ? `amb-field ${containerClassName}` : 'amb-field'}>
      {label ? (
        <label htmlFor={textareaId} className="amb-field-label">
          <span>{label}</span>
          {required ? (
            <span className="amb-field-required" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}
      <textarea
        id={textareaId}
        required={required}
        className={className ? `amb-textarea ${className}` : 'amb-textarea'}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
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
