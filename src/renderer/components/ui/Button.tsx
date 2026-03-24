import { forwardRef } from 'react'
import { motion, HTMLMotionProps } from 'framer-motion'
import { Loader } from 'lucide-react'

type Variant = 'primary' | 'ghost' | 'danger' | 'icon'
type Size    = 'sm' | 'md' | 'lg'

interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?:  Variant
  size?:     Size
  loading?:  boolean
  icon?:     React.ReactNode
  children?: React.ReactNode
}

const VARIANTS: Record<Variant, string> = {
  primary: `bg-accent text-white border border-accent
             hover:bg-accent-hover hover:shadow-glow
             disabled:opacity-50 disabled:cursor-not-allowed`,
  ghost:   `bg-transparent text-text-secondary border border-border
             hover:bg-surface2 hover:text-text-primary hover:border-border-bright
             disabled:opacity-40 disabled:cursor-not-allowed`,
  danger:  `bg-transparent text-danger border border-[#FF475744]
             hover:bg-[#FF475722] hover:border-danger
             disabled:opacity-40 disabled:cursor-not-allowed`,
  icon:    `bg-transparent text-text-muted border-none
             hover:bg-surface2 hover:text-text-primary
             disabled:opacity-40 disabled:cursor-not-allowed`,
}

const SIZES: Record<Size, string> = {
  sm: 'h-7  px-3    text-xs  gap-1.5 rounded-md',
  md: 'h-9  px-4    text-sm  gap-2   rounded-md',
  lg: 'h-11 px-5    text-base gap-2  rounded-lg',
}

const ICON_SIZES: Record<Size, string> = {
  sm: 'w-7  h-7  rounded-md',
  md: 'w-9  h-9  rounded-md',
  lg: 'w-11 h-11 rounded-lg',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading, icon, children, className = '', ...props }, ref) => {
    const isIcon = variant === 'icon' || (!children && icon)
    const sizeClass = isIcon ? ICON_SIZES[size] : SIZES[size]

    return (
      <motion.button
        ref={ref}
        whileTap={{ scale: props.disabled ? 1 : 0.95 }}
        transition={{ type: 'spring', stiffness: 500, damping: 30 }}
        className={`
          inline-flex items-center justify-center font-semibold
          transition-colors duration-150 select-none
          ${VARIANTS[variant]} ${sizeClass} ${className}
        `}
        {...props}
      >
        {loading
          ? <Loader size={14} className="animate-spin" />
          : icon && <span className="flex-shrink-0">{icon}</span>
        }
        {children && <span>{children}</span>}
      </motion.button>
    )
  }
)

Button.displayName = 'Button'
