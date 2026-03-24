import { motion } from 'framer-motion'

type ProgressVariant = 'accent' | 'success' | 'warning' | 'danger'

interface ProgressBarProps {
  value:      number        // 0–1
  variant?:   ProgressVariant
  animated?:  boolean       // striped shimmer while running
  height?:    number        // px, default 4
  label?:     string        // left label
  speed?:     string        // e.g. "2.4 MiB/s"
  eta?:       string        // e.g. "00:01:20"
  showPct?:   boolean
  className?: string
}

const TRACK_COLORS: Record<ProgressVariant, string> = {
  accent:  'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger:  'bg-danger',
}

export function ProgressBar({
  value, variant = 'accent', animated, height = 4,
  label, speed, eta, showPct = false, className = '',
}: ProgressBarProps) {
  const pct = Math.round(Math.min(1, Math.max(0, value)) * 100)

  return (
    <div className={`w-full ${className}`}>
      {/* Top row: label + metrics */}
      {(label || speed || eta || showPct) && (
        <div className="flex items-center justify-between mb-1.5">
          {label && (
            <span className="text-xs text-text-secondary font-medium truncate mr-2">
              {label}
            </span>
          )}
          <div className="flex items-center gap-3 ml-auto flex-shrink-0">
            {speed && (
              <span className="text-xs font-mono text-accent">{speed}</span>
            )}
            {eta && (
              <span className="text-xs text-text-muted">ETA {eta}</span>
            )}
            {showPct && (
              <span className="text-xs font-mono font-bold text-text-primary w-8 text-right">
                {pct}%
              </span>
            )}
          </div>
        </div>
      )}

      {/* Track */}
      <div
        className="w-full bg-surface3 rounded-full overflow-hidden"
        style={{ height: `${height}px` }}
      >
        <motion.div
          className={`h-full rounded-full relative overflow-hidden ${TRACK_COLORS[variant]}`}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
        >
          {/* Shimmer stripe when animated */}
          {animated && pct < 100 && (
            <div
              className="absolute inset-0 opacity-30"
              style={{
                background: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.4) 50%, transparent 100%)',
                backgroundSize: '200% 100%',
                animation: 'shimmer 1.6s ease-in-out infinite',
              }}
            />
          )}
        </motion.div>
      </div>
    </div>
  )
}
