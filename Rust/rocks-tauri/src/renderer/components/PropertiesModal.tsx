import { motion, AnimatePresence } from 'framer-motion'
import { X, Download, Music, Image, FileText, FolderOpen, Copy } from 'lucide-react'

interface Job {
  id?: string; key?: string; url: string; title: string
  task?: string; status: string; progress?: number; pct?: number
  speed?: string; eta?: string; quality?: string; audio_only?: boolean
  out_path?: string; file_path?: string | null; error?: string | null
  engine?: string; turbo?: boolean
}

interface Props { job: Job | null; onClose: () => void }

const TASK_ICON: Record<string, React.ReactNode> = {
  video: <Download size={14}/>,
  audio: <Music size={14}/>,
  thumb: <Image size={14}/>,
  subs:  <FileText size={14}/>,
}

const STATUS_COLOR: Record<string, string> = {
  downloading: 'var(--accent-color)',
  complete:    'var(--success-color)',
  error:       'var(--danger-color)',
  paused:      'var(--warning-color)',
  pending:     'var(--text-tertiary)',
  cancelled:   'var(--text-tertiary)',
}

function Row({ label, value, mono = false, accent = false }: {
  label: string; value: string; mono?: boolean; accent?: boolean
}) {
  const copy = () => navigator.clipboard.writeText(value).catch(() => {})
  return (
    <div style={{
      display: 'flex', gap: '12px', padding: '10px 0',
      borderBottom: '0.5px solid var(--border-color)',
    }}>
      <span style={{ fontSize: '11px', color: 'var(--text-muted)', width: '88px',
        flexShrink: 0, paddingTop: '1px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
        {label}
      </span>
      <span style={{
        fontSize: mono ? '11px' : '12px', color: accent ? 'var(--accent-text)' : 'var(--text-primary)',
        fontFamily: mono ? 'monospace' : 'inherit', flex: 1, wordBreak: 'break-all',
        lineHeight: 1.5,
      }}>
        {value || '—'}
      </span>
      {mono && value && (
        <button onClick={copy} title="Copy" style={{
          flexShrink: 0, background: 'none', border: 'none', cursor: 'pointer',
          color: 'var(--text-muted)', padding: '0 2px', alignSelf: 'flex-start',
        }}>
          <Copy size={11}/>
        </button>
      )}
    </div>
  )
}

export default function PropertiesModal({ job, onClose }: Props) {
  if (!job) return null

  const task     = job.task || (job.audio_only ? 'audio' : 'video')
  const progress = Math.round(job.progress ?? job.pct ?? 0)
  const filePath = job.file_path || job.out_path || ''
  const jobId    = job.id || job.key || ''

  const reveal = () => {
    const w = window as any
    if (w.electron?.showItemInFolder && filePath) {
      w.electron.showItemInFolder(filePath)
    } else if (filePath) {
      fetch(`http://localhost:7433/api/jobs/${jobId}/reveal`, { method: 'POST' }).catch(() => {})
    }
  }

  return (
    <AnimatePresence>
      {job && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            style={{
              position: 'fixed', inset: 0, zIndex: 1000,
              background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
            }}
          />

          {/* Modal — perfectly centered */}
          <motion.div
            initial={{ opacity: 0, scale: 0.93, y: 12 }}
            animate={{ opacity: 1, scale: 1,    y: 0  }}
            exit={{   opacity: 0, scale: 0.93, y: 8  }}
            transition={{ type: 'spring', stiffness: 480, damping: 34 }}
            style={{
              position: 'fixed',
              top: '50%', left: '50%',
              transform: 'translate(-50%, -50%)',
              zIndex: 1001,
              width: '480px', maxWidth: 'calc(100vw - 40px)',
              background: 'var(--bg-card)',
              border: '0.5px solid var(--border-color-strong)',
              borderRadius: '14px',
              boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
              overflow: 'hidden',
              display: 'flex', flexDirection: 'column',
            }}
          >
            {/* Header */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '16px 20px', borderBottom: '0.5px solid var(--border-color)',
              background: 'var(--bg-secondary)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{
                  width: '28px', height: '28px', borderRadius: '8px',
                  background: 'var(--accent-bg)', border: '0.5px solid var(--accent-color)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  color: 'var(--accent-color)',
                }}>
                  {TASK_ICON[task] || <Download size={14}/>}
                </div>
                <div>
                  <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    Job Properties
                  </p>
                  <p style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginTop: '1px' }}>
                    {task.toUpperCase()} · {job.quality || 'best'}
                  </p>
                </div>
              </div>
              <button onClick={onClose} style={{
                width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'none', border: 'none', cursor: 'pointer',
                color: 'var(--text-secondary)', borderRadius: '6px',
              }}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                <X size={15}/>
              </button>
            </div>

            {/* Title bar */}
            <div style={{ padding: '12px 20px', borderBottom: '0.5px solid var(--border-color)' }}>
              <p style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)', lineHeight: 1.5,
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {job.title?.length > 3 ? job.title : 'Untitled'}
              </p>
            </div>

            {/* Progress bar */}
            <div style={{ padding: '10px 20px', borderBottom: '0.5px solid var(--border-color)',
              display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ flex: 1, height: '5px', borderRadius: '3px', background: 'var(--bg-tertiary)', overflow: 'hidden' }}>
                <div style={{
                  height: '100%', borderRadius: '3px', transition: 'width 0.4s ease',
                  width: `${job.status === 'complete' ? 100 : progress}%`,
                  background: STATUS_COLOR[job.status] || 'var(--accent-color)',
                }}/>
              </div>
              <span style={{
                fontSize: '12px', fontWeight: 600, minWidth: '38px', textAlign: 'right',
                color: STATUS_COLOR[job.status] || 'var(--text-secondary)',
              }}>
                {job.status === 'complete' ? '100%' : `${progress}%`}
              </span>
            </div>

            {/* Details */}
            <div style={{ padding: '4px 20px', maxHeight: '320px', overflowY: 'auto' }}>
              <Row label="Status"   value={job.status.toUpperCase()} accent />
              <Row label="Speed"    value={job.speed || '—'} />
              <Row label="ETA"      value={job.eta || '—'} />
              <Row label="Engine"   value={(job.engine === 'turbo' || job.turbo) ? 'Turbo ×16 (aria2c)' : 'Standard (yt-dlp)'} />
              <Row label="URL"      value={job.url} mono />
              <Row label="Job ID"   value={jobId} mono />
              {filePath && <Row label="Saved to" value={filePath} mono />}
              {job.error && <Row label="Error" value={job.error} accent />}
            </div>

            {/* Footer */}
            <div style={{
              display: 'flex', justifyContent: 'flex-end', gap: '8px',
              padding: '14px 20px', borderTop: '0.5px solid var(--border-color)',
              background: 'var(--bg-secondary)',
            }}>
              {filePath && (
                <button onClick={reveal} style={{
                  display: 'flex', alignItems: 'center', gap: '6px',
                  fontSize: '12px', color: 'var(--text-secondary)',
                  background: 'var(--bg-tertiary)', border: '0.5px solid var(--border-color)',
                  padding: '6px 12px', borderRadius: '7px', cursor: 'pointer',
                }}
                  onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-primary)')}
                  onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
                >
                  <FolderOpen size={13}/> Reveal in Explorer
                </button>
              )}
              <button onClick={onClose} style={{
                fontSize: '12px', fontWeight: 500, color: '#fff',
                background: 'var(--accent-color)', border: 'none',
                padding: '6px 20px', borderRadius: '7px', cursor: 'pointer',
              }}>
                Close
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
