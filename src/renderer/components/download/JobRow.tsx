import { useState, memo } from 'react'
import {
  Download, Pause, Play, StopCircle, FolderOpen,
  RefreshCw, Clipboard, Info, X, Loader,
} from 'lucide-react'
import { api } from '../../lib/api'
import type { Job } from '../../hooks/useJobManager'
import { API_BASE } from '../../lib/constants'


export function callReveal(job: Job) {
  const fp  = job.file_path
  const el  = (window as any).electron
  if (fp && el?.showItemInFolder) { el.showItemInFolder(fp); return }
  fetch(`${API_BASE}/api/jobs/${job.id}/reveal`, { method: 'POST' }).catch(() => {})
}

export function openFile(job: Job) {
  const fp = job.file_path
  const el = (window as any).electron
  if (fp && el?.openExternal) { el.openExternal(fp); return }
  if (fp) fetch(`${API_BASE}/api/jobs/${job.id}/reveal`, { method: 'POST' }).catch(() => {})
}

function badge(bg: string, col: string): React.CSSProperties {
  return { fontSize: 10, fontWeight: 600, padding: '1px 7px', borderRadius: 10, background: bg, color: col }
}

function ctrlBtn(color?: string): React.CSSProperties {
  return {
    width: 26, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: 5, border: 'none', background: 'transparent',
    color: color || 'var(--c-text3)', cursor: 'pointer',
    transition: 'background .1s, color .1s',
  }
}

interface Props {
  job: Job
  onOpenProps: () => void
  onRetry: (job: Job) => void
}

// memo prevents re-rendering every row when any other job updates
const JobRow = memo(function JobRow({ job, onOpenProps, onRetry }: Props) {
  const [hovered, setHovered] = useState(false)
  const isActive    = job.status === 'downloading'
  const isPending   = job.status === 'pending'
  const isPaused    = job.status === 'paused'
  const isDone      = job.status === 'complete'
  const isError     = job.status === 'error'
  const isCancelled = job.status === 'cancelled'
  const pct = isDone ? 100 : Math.round(job.progress || 0)

  const statusBadge = () => {
    if (isPending)   return <span style={badge('var(--c-surface3)', 'var(--c-text3)')}>Starting…</span>
    if (isActive)    return <span style={badge('var(--c-accent-bg)', 'var(--c-accent2)')}>● Downloading</span>
    if (isPaused)    return <span style={badge('var(--c-amber-bg)', 'var(--c-amber)')}>⏸ Paused</span>
    if (isDone)      return <span style={badge('var(--c-green-bg)', 'var(--c-green)')}>✓ Done</span>
    if (isError)     return <span style={badge('var(--c-red-bg)', 'var(--c-red)')}>✕ Failed</span>
    if (isCancelled) return <span style={badge('var(--c-surface3)', 'var(--c-text4)')}>Cancelled</span>
    return null
  }

  const stop = (e: React.MouseEvent) => { e.stopPropagation(); api.cancelJob(job.id).catch(() => {}) }
  const pause  = (e: React.MouseEvent) => { e.stopPropagation(); api.pauseJob(job.id).catch(() => {}) }
  const resume = (e: React.MouseEvent) => { e.stopPropagation(); api.resumeJob(job.id).catch(() => {}) }
  const remove = (e: React.MouseEvent) => { e.stopPropagation(); api.clearJob(job.id).catch(() => {}) }
  const reveal = (e: React.MouseEvent) => { e.stopPropagation(); callReveal(job) }
  const open   = (e: React.MouseEvent) => { e.stopPropagation(); openFile(job) }
  const retry  = (e: React.MouseEvent) => { e.stopPropagation(); onRetry(job) }
  const copyUrl = (e: React.MouseEvent) => { e.stopPropagation(); navigator.clipboard.writeText(job.url).catch(() => {}) }

  return (
    <div
      className="job-card"
      style={{ marginBottom: 6, cursor: 'default', position: 'relative' }}
      onDoubleClick={onOpenProps}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {/* Thumbnail */}
        <div style={{ width: 48, height: 30, borderRadius: 5, overflow: 'hidden',
          flexShrink: 0, background: 'var(--c-surface3)', position: 'relative' }}>
          {job.thumbnail
            ? <img src={job.thumbnail} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }}/>
            : <div style={{ width: '100%', height: '100%', display: 'flex',
                alignItems: 'center', justifyContent: 'center' }}>
                <Download size={13} color="var(--c-text4)"/>
              </div>
          }
          {isPending && (
            <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.6)',
              display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Loader size={12} color="var(--c-accent2)"
                style={{ animation: 'spin .8s linear infinite' }}/>
            </div>
          )}
        </div>

        {/* Title + meta */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ fontSize: 12, fontWeight: 500, color: 'var(--c-text1)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginBottom: 3 }}>
            {job.title || job.url}
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {statusBadge()}
            {job.quality && <span style={{ fontSize: 10, color: 'var(--c-text3)' }}>{job.quality}</span>}
            {isActive && job.speed && <span style={{ fontSize: 10, color: 'var(--c-text3)' }}>{job.speed}</span>}
            {isActive && job.eta   && <span style={{ fontSize: 10, color: 'var(--c-text4)' }}>ETA {job.eta}</span>}
            {isError && job.error  && (
              <span style={{ fontSize: 10, color: 'var(--c-red)', overflow: 'hidden',
                textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 220 }}>
                {job.error.slice(0, 100)}
              </span>
            )}
          </div>
        </div>

        {/* Percent */}
        {(isActive || isPaused) && (
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--c-text2)',
            minWidth: 34, textAlign: 'right', flexShrink: 0 }}>
            {pct}%
          </span>
        )}

        {/* Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0,
          opacity: (isActive || isPaused || hovered) ? 1 : 0, transition: 'opacity .15s' }}>

          {isActive  && <button title="Pause"  onClick={pause}  style={ctrlBtn()}><Pause size={12}/></button>}
          {isPaused  && <button title="Resume" onClick={resume} style={ctrlBtn()}><Play size={12}/></button>}
          {(isActive || isPaused) && (
            <button title="Stop" onClick={stop} style={ctrlBtn('var(--c-red)')}>
              <StopCircle size={12}/>
            </button>
          )}
          {isDone && <>
            <button title="Open file"     onClick={open}   style={ctrlBtn()}><Play size={12}/></button>
            <button title="Show in folder" onClick={reveal} style={ctrlBtn()}><FolderOpen size={12}/></button>
          </>}
          {(isError || isCancelled) && (
            <button title="Retry" onClick={retry} style={ctrlBtn('var(--c-accent)')}>
              <RefreshCw size={12}/>
            </button>
          )}
          {hovered && <>
            <button title="Copy URL" onClick={copyUrl} style={ctrlBtn()}><Clipboard size={12}/></button>
            <button title="Properties" onClick={e => { e.stopPropagation(); onOpenProps() }}
              style={ctrlBtn()}><Info size={12}/></button>
          </>}
          {(isDone || isError || isCancelled) && (
            <button title="Remove" onClick={remove} style={ctrlBtn()}><X size={12}/></button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      {!isCancelled && (
        <div style={{ marginTop: 8 }}>
          <div className="progress-track" style={{ height: 3 }}>
            <div
              className={`progress-fill ${isDone ? 'done' : isError ? 'error' : isPaused ? 'paused' : ''}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}
    </div>
  )
}
})

export default JobRow
