import { motion } from 'framer-motion'

interface CardProps {
  children:   React.ReactNode
  className?: string
  hover?:     boolean
  padding?:   'none' | 'sm' | 'md' | 'lg'
  onClick?:   () => void
}

const PADDING = {
  none: '',
  sm:   'p-4',
  md:   'p-5',
  lg:   'p-6',
}

export function Card({ children, className = '', hover, padding = 'md', onClick }: CardProps) {
  const isClickable = !!onClick || hover

  return (
    <motion.div
      onClick={onClick}
      whileHover={isClickable ? { y: -1 } : undefined}
      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      className={`
        relative bg-surface border border-border rounded-lg
        shadow-card overflow-hidden
        transition-colors duration-200
        ${isClickable ? 'cursor-pointer hover:border-border-bright hover:shadow-card-hover' : ''}
        ${PADDING[padding]}
        ${className}
      `}
      style={{
        background: 'linear-gradient(135deg, #1A1D2E 0%, #1E2235 100%)',
      }}
    >
      {children}
    </motion.div>
  )
}

/* ── Card sub-components ─────────────────────────────────────── */
export function CardHeader({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex items-center justify-between pb-4 mb-4 border-b border-border ${className}`}>
      {children}
    </div>
  )
}

export function CardTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="text-sm font-semibold text-text-primary">{children}</h3>
}

export function CardBody({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={className}>{children}</div>
}
