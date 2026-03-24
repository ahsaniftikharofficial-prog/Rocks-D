interface SkeletonProps {
  width?:     string | number
  height?:    string | number
  rounded?:   'sm' | 'md' | 'lg' | 'full'
  className?: string
}

const ROUNDED = {
  sm:   'rounded-sm',
  md:   'rounded-md',
  lg:   'rounded-lg',
  full: 'rounded-full',
}

export function Skeleton({ width, height = 16, rounded = 'md', className = '' }: SkeletonProps) {
  return (
    <div
      className={`bg-surface3 ${ROUNDED[rounded]} animate-shimmer ${className}`}
      style={{
        width:  width ?? '100%',
        height: typeof height === 'number' ? `${height}px` : height,
        background: 'linear-gradient(90deg, #1E2235 25%, #252840 50%, #1E2235 75%)',
        backgroundSize: '200% 100%',
        animation: 'shimmer 1.8s ease-in-out infinite',
      }}
    />
  )
}

/* ── Preset skeleton layouts ─────────────────────────────────── */
export function SkeletonRow() {
  return (
    <div className="flex items-center gap-4 px-6 py-4 border-b border-border">
      <Skeleton width={14} height={14} rounded="full" />
      <div className="flex-1 space-y-2">
        <Skeleton height={13} width="55%" />
        <Skeleton height={11} width="35%" />
      </div>
      <Skeleton width={40} height={13} />
      <Skeleton width={32} height={13} />
    </div>
  )
}

export function SkeletonCard() {
  return (
    <div className="p-5 space-y-3">
      <div className="flex items-center gap-3">
        <Skeleton width={36} height={36} rounded="lg" />
        <div className="flex-1 space-y-2">
          <Skeleton height={14} width="40%" />
          <Skeleton height={11} width="60%" />
        </div>
      </div>
      <Skeleton height={4} rounded="full" />
    </div>
  )
}
