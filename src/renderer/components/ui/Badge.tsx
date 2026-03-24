type BadgeVariant = 'accent' | 'success' | 'danger' | 'warning' | 'muted' | 'coral'

interface BadgeProps {
  variant?:  BadgeVariant
  children:  React.ReactNode
  dot?:      boolean
  className?: string
}

const BADGE_STYLES: Record<BadgeVariant, string> = {
  accent:  'bg-accent-muted  text-accent  border border-[#6C63FF33]',
  success: 'bg-[#4ECDC422]   text-success border border-[#4ECDC444]',
  danger:  'bg-[#FF475722]   text-danger  border border-[#FF475744]',
  warning: 'bg-[#FFE66D22]   text-warning border border-[#FFE66D44]',
  muted:   'bg-surface3      text-text-secondary border border-border',
  coral:   'bg-coral-muted   text-coral   border border-[#FF6B6B33]',
}

const DOT_STYLES: Record<BadgeVariant, string> = {
  accent:  'bg-accent',
  success: 'bg-success',
  danger:  'bg-danger',
  warning: 'bg-warning',
  muted:   'bg-text-muted',
  coral:   'bg-coral',
}

export function Badge({ variant = 'muted', children, dot, className = '' }: BadgeProps) {
  return (
    <span className={`
      inline-flex items-center gap-1.5
      px-2 py-0.5 rounded-sm
      text-xs font-semibold leading-none
      ${BADGE_STYLES[variant]} ${className}
    `}>
      {dot && (
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${DOT_STYLES[variant]}`} />
      )}
      {children}
    </span>
  )
}
