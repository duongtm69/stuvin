'use client'

import * as React from 'react'

// ============================================================
// Form Controls — STUVIN Design System v3.0
// Semantic Form Primitives: Input, Select, Textarea, Checkbox, Radio, Switch
// ============================================================

export type FormValidationState = 'default' | 'success' | 'warning' | 'error'

interface CommonFieldProps {
  label?: string
  helperText?: string
  errorText?: string
  validationState?: FormValidationState
  containerClassName?: string
}

// ------------------------------------------------------------
// 1. Input
// ------------------------------------------------------------

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement>, CommonFieldProps {
  leftIcon?: React.ReactNode
  rightIcon?: React.ReactNode
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      helperText,
      errorText,
      validationState = 'default',
      leftIcon,
      rightIcon,
      disabled,
      className = '',
      id,
      ...props
    },
    ref,
  ) => {
    const inputId = id || React.useId()
    const state = errorText ? 'error' : validationState

    const borderStyle =
      state === 'error'
        ? 'border-[var(--state-danger-text)] focus:ring-[var(--state-danger-text)]/20'
        : state === 'warning'
        ? 'border-[var(--state-warning-text)] focus:ring-[var(--state-warning-text)]/20'
        : state === 'success'
        ? 'border-[var(--state-success-text)] focus:ring-[var(--state-success-text)]/20'
        : 'border-[var(--border-default)] focus:border-[var(--brand-primary)] focus:ring-[var(--brand-primary)]/20'

    return (
      <div className="w-full space-y-1.5 font-inter">
        {label && (
          <label htmlFor={inputId} className="block text-xs font-semibold text-[var(--text-primary)]">
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <span className="absolute left-3 text-[var(--text-muted)] pointer-events-none flex items-center">
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            disabled={disabled}
            className={`w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-surface)] text-[var(--text-primary)] border rounded-xl placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 transition-all disabled:opacity-50 disabled:bg-[var(--bg-surface-muted)] disabled:cursor-not-allowed ${
              leftIcon ? 'pl-9' : ''
            } ${rightIcon ? 'pr-9' : ''} ${borderStyle} ${className}`}
            {...props}
          />
          {rightIcon && (
            <span className="absolute right-3 text-[var(--text-muted)] pointer-events-none flex items-center">
              {rightIcon}
            </span>
          )}
        </div>
        {(errorText || helperText) && (
          <p
            className={`text-xs ${
              state === 'error'
                ? 'text-[var(--state-danger-text)]'
                : 'text-[var(--text-muted)]'
            }`}
          >
            {errorText || helperText}
          </p>
        )}
      </div>
    )
  },
)

Input.displayName = 'Input'

// ------------------------------------------------------------
// 2. Textarea
// ------------------------------------------------------------

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    CommonFieldProps {}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      label,
      helperText,
      errorText,
      validationState = 'default',
      disabled,
      className = '',
      id,
      rows = 3,
      ...props
    },
    ref,
  ) => {
    const textareaId = id || React.useId()
    const state = errorText ? 'error' : validationState

    const borderStyle =
      state === 'error'
        ? 'border-[var(--state-danger-text)] focus:ring-[var(--state-danger-text)]/20'
        : 'border-[var(--border-default)] focus:border-[var(--brand-primary)] focus:ring-[var(--brand-primary)]/20'

    return (
      <div className="w-full space-y-1.5 font-inter">
        {label && (
          <label htmlFor={textareaId} className="block text-xs font-semibold text-[var(--text-primary)]">
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          disabled={disabled}
          className={`w-full px-3 py-2 text-sm bg-[var(--bg-surface)] text-[var(--text-primary)] border rounded-xl placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 transition-all disabled:opacity-50 disabled:bg-[var(--bg-surface-muted)] disabled:cursor-not-allowed ${borderStyle} ${className}`}
          {...props}
        />
        {(errorText || helperText) && (
          <p
            className={`text-xs ${
              state === 'error' ? 'text-[var(--state-danger-text)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {errorText || helperText}
          </p>
        )}
      </div>
    )
  },
)

Textarea.displayName = 'Textarea'

// ------------------------------------------------------------
// 3. Select
// ------------------------------------------------------------

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement>, CommonFieldProps {
  options?: Array<{ label: string; value: string | number; disabled?: boolean }>
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    {
      label,
      helperText,
      errorText,
      validationState = 'default',
      options,
      children,
      disabled,
      className = '',
      id,
      ...props
    },
    ref,
  ) => {
    const selectId = id || React.useId()
    const state = errorText ? 'error' : validationState

    return (
      <div className="w-full space-y-1.5 font-inter">
        {label && (
          <label htmlFor={selectId} className="block text-xs font-semibold text-[var(--text-primary)]">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={selectId}
          disabled={disabled}
          className={`w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-xl focus:outline-none focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/20 transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
            state === 'error' ? 'border-[var(--state-danger-text)]' : ''
          } ${className}`}
          {...props}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        {(errorText || helperText) && (
          <p
            className={`text-xs ${
              state === 'error' ? 'text-[var(--state-danger-text)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {errorText || helperText}
          </p>
        )}
      </div>
    )
  },
)

Select.displayName = 'Select'

// ------------------------------------------------------------
// 4. Checkbox
// ------------------------------------------------------------

export interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode
  description?: string
}

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ label, description, className = '', disabled, id, ...props }, ref) => {
    const checkId = id || React.useId()

    return (
      <div className="flex items-start gap-2.5 font-inter select-none">
        <input
          ref={ref}
          type="checkbox"
          id={checkId}
          disabled={disabled}
          className={`h-4 w-4 rounded-md border-[var(--border-default)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] focus:ring-offset-0 bg-[var(--bg-surface)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 transition-colors mt-0.5 ${className}`}
          {...props}
        />
        {label && (
          <label htmlFor={checkId} className="text-xs text-[var(--text-primary)] cursor-pointer leading-tight">
            <span className="font-medium block">{label}</span>
            {description && <span className="text-[11px] text-[var(--text-muted)] block mt-0.5">{description}</span>}
          </label>
        )}
      </div>
    )
  },
)

Checkbox.displayName = 'Checkbox'

// ------------------------------------------------------------
// 5. Radio
// ------------------------------------------------------------

export interface RadioProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode
  description?: string
}

export const Radio = React.forwardRef<HTMLInputElement, RadioProps>(
  ({ label, description, className = '', disabled, id, ...props }, ref) => {
    const radioId = id || React.useId()

    return (
      <div className="flex items-start gap-2.5 font-inter select-none">
        <input
          ref={ref}
          type="radio"
          id={radioId}
          disabled={disabled}
          className={`h-4 w-4 border-[var(--border-default)] text-[var(--brand-primary)] focus:ring-[var(--brand-primary)] focus:ring-offset-0 bg-[var(--bg-surface)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 transition-colors mt-0.5 ${className}`}
          {...props}
        />
        {label && (
          <label htmlFor={radioId} className="text-xs text-[var(--text-primary)] cursor-pointer leading-tight">
            <span className="font-medium block">{label}</span>
            {description && <span className="text-[11px] text-[var(--text-muted)] block mt-0.5">{description}</span>}
          </label>
        )}
      </div>
    )
  },
)

Radio.displayName = 'Radio'

// ------------------------------------------------------------
// 6. Switch (Toggle)
// ------------------------------------------------------------

export interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: React.ReactNode
  description?: string
  disabled?: boolean
  id?: string
  className?: string
}

export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  id,
  className = '',
}: SwitchProps) {
  const switchId = id || React.useId()

  return (
    <div className={`flex items-center justify-between gap-3 font-inter select-none ${className}`}>
      {label && (
        <label htmlFor={switchId} className="text-xs text-[var(--text-primary)] cursor-pointer">
          <span className="font-medium block">{label}</span>
          {description && <span className="text-[11px] text-[var(--text-muted)] block mt-0.5">{description}</span>}
        </label>
      )}
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40 disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? 'bg-[var(--brand-primary)]' : 'bg-[var(--border-strong)]'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  )
}
