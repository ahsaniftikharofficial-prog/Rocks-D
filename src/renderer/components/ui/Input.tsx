import { forwardRef, useState } from 'react'
import { motion } from 'framer-motion'

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?:    string
  error?:    string
  hint?:     string
  icon?:     React.ReactNode
  suffix?:   React.ReactNode
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, icon, suffix, className = '', ...props }, ref) => {
    const [focused, setFocused] = useState(false)

    return (
      <div className="flex flex-col gap-1.5 w-full">
        {label && (
          <label className="text-xs font-semibold text-text-secondary tracking-wide uppercase">
            {label}
          </label>
        )}

        <motion.div
          animate={{
            boxShadow: error
              ? '0 0 0 1.5px #FF4757'
              : focused
                ? '0 0 0 1.5px #6C63FF, 0 0 20px rgba(108,99,255,0.15)'
                : '0 0 0 1px #2A2D3E',
          }}
          transition={{ duration: 0.15 }}
          className="relative flex items-center bg-surface rounded-md overflow-hidden"
        >
          {icon && (
            <span className={`absolute left-3 flex-shrink-0 transition-colors duration-150
              ${focused ? 'text-accent' : 'text-text-muted'}`}>
              {icon}
            </span>
          )}

          <input
            ref={ref}
            onFocus={e => { setFocused(true); props.onFocus?.(e) }}
            onBlur={e  => { setFocused(false); props.onBlur?.(e) }}
            className={`
              w-full bg-transparent py-2.5 text-sm text-text-primary
              placeholder:text-text-muted outline-none
              ${icon   ? 'pl-9'  : 'pl-3'}
              ${suffix ? 'pr-10' : 'pr-3'}
              ${className}
            `}
            style={{ userSelect: 'text' }}
            {...props}
          />

          {suffix && (
            <span className="absolute right-3 flex-shrink-0 text-text-muted">
              {suffix}
            </span>
          )}
        </motion.div>

        {error && <p className="text-xs text-danger">{error}</p>}
        {hint  && !error && <p className="text-xs text-text-muted">{hint}</p>}
      </div>
    )
  }
)

Input.displayName = 'Input'
