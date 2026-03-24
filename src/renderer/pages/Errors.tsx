import { useState, useEffect, useMemo } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  AlertCircle, Search, Trash2, RefreshCw, X,
  ChevronDown, ChevronRight, Clock, Link,
  AlertTriangle, Info, Shield
} from 'lucide-react'
import { api } from '../lib/api'
import { Button, Badge, Card, useToast, Skeleton } from '../components/ui'
import { API_BASE } from '../lib/constants'

interface ErrorEntry {
  key?: string
  url?: string
  title?: string
  error?: string
  error_code?: string
  ts?: number
  task?: string
}

// Error code → fix hint mapping (mirrors your Python _classify_error logic)
const ERROR_HINTS: Record<string, { label: string; hint: string; variant: 'danger'|'warning'|'muted' }> = {
  STALL_TIMEOUT:   { label:'Stall Timeout',     hint:'Connection stalled. Check internet or increase stall timeout in Settings.',    variant:'warning' },
  RATE_LIMIT:      { label:'Rate Limited',       hint:'Too many requests. The server is throttling you. Wait a few minutes.',         variant:'warning' },
  HTTP_403:        { label:'Access Denied',      hint:'403 Forbidden. The server rejected the request. Try Standard engine.',        variant:'danger'  },
  GEO_BLOCK:       { label:'Geo Blocked',        hint:'This content is not available in your region. Use a VPN.',                   variant:'danger'  },
  LOGIN_REQUIRED:  { label:'Login Required',     hint:'This content requires authentication. Private or members-only video.',        variant:'danger'  },
  BOT_CHALLENGE:   { label:'Bot Challenge',      hint:'CAPTCHA detected. Try again later or use a different IP.',                   variant:'danger'  },
  SSL_TLS:         { label:'SSL Error',          hint:'Certificate or TLS handshake failed. Check your system clock and firewall.', variant:'warning' },
  DNS_RESOLVE:     { label:'DNS Error',          hint:'Could not resolve hostname. Check your internet connection.',                variant:'warning' },
  PATH_TOO_LONG:   { label:'Path Too Long',      hint:'File path exceeds Windows limit. Use a shorter save directory name.',        variant:'warning' },
  JSON_PARSE:      { label:'JSON Parse Error',   hint:'yt-dlp could not parse the response. The site may have changed.',           variant:'warning' },
  DISK_IO:         { label:'Disk I/O Error',     hint:'No space left on device or read-only filesystem.',                          variant:'danger'  },
  PERMISSION:      { label:'Permission Denied',  hint:'Cannot write to the save directory. Check folder permissions.',             variant:'danger'  },
  FFMPEG:          { label:'FFmpeg Error',       hint:'FFmpeg failed. Make sure ffmpeg is installed and accessible.',              variant:'warning' },
  OUTPUT_SIZE:     { label:'Output Too Small',   hint:'Downloaded file is much smaller than expected. May be incomplete.',         variant:'warning' },
  MEDIA_PROBE:     { label:'Media Probe Failed', hint:'ffprobe found the file corrupt or empty. Try re-downloading.',             variant:'warning' },
  ALREADY_EXISTS:  { label:'Already Exists',     hint:'File already downloaded. Change file exists behavior in Settings.',         variant:'muted'   },
  UNSUPPORTED:     { label:'Unsupported URL',    hint:'yt-dlp does not support this site or URL format.',                         variant:'danger'  },
  NETWORK:         { label:'Network Error',      hint:'General network error. Check your internet connection.',                   variant:'warning' },
  RANGE_416:       { label:'Range Error',        hint:'Resume range mismatch. Partial file was cleared, retry will restart.',     variant:'warning' },
  UNKNOWN:         { label:'Unknown Error',      hint:'An unexpected error occurred. Check the error message for details.',       variant:'muted'   },
}

function timeAgo(ts: number): string {
  const diff = Date.now()/1000 - ts
  if (diff < 60)    return 'just now'
  if (diff < 3600)  return `${Math.floor(diff/60)}m ago`
  if (diff < 86400) return `${Math.floor(diff/3600)}h ago`
  return `${Math.floor(diff/86400)}d ago`
}

function ErrorRow({ entry, onRetry }: {
  entry: ErrorEntry
  onRetry: (msg: string, ok: boolean) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const code = entry.error_code || 'UNKNOWN'
  const hint = ERROR_HINTS[code] || ERROR_HINTS['UNKNOWN']

  return (
    <motion.div layout initial={{ opacity:0, y:4 }} animate={{ opacity:1, y:0 }}
      className="border-b border-border last:border-0"
    >
      {/* Summary row */}
      <button
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-surface2
                   transition-colors text-left group"
      >
        {/* Expand icon */}
        <span className="text-text-muted flex-shrink-0">
          {expanded ? <ChevronDown size={13}/> : <ChevronRight size={13}/>}
        </span>

        {/* Error code badge */}
        <Badge variant={hint.variant} className="flex-shrink-0 text-[10px] font-mono">
          {hint.label}
        </Badge>

        {/* Title */}
        <p className="flex-1 text-sm font-medium text-text-primary truncate">
          {entry.title || entry.url || 'Unknown'}
        </p>

        {/* Time */}
        {entry.ts && (
          <span className="text-xs text-text-muted flex-shrink-0 flex items-center gap-1">
            <Clock size={10}/>
            {timeAgo(entry.ts)}
          </span>
        )}
      </button>

      {/* Expanded detail */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height:0, opacity:0 }}
            animate={{ height:'auto', opacity:1 }}
            exit={{ height:0, opacity:0 }}
            transition={{ duration:0.2 }}
            className="overflow-hidden"
          >
            <div className="px-5 pb-4 space-y-3 border-t border-border bg-bg">
              {/* Fix hint */}
              <div className="flex items-start gap-2 p-3 bg-surface rounded-lg mt-3">
                <Info size={13} className="text-accent flex-shrink-0 mt-0.5"/>
                <div>
                  <p className="text-xs font-semibold text-text-primary mb-0.5">How to fix</p>
                  <p className="text-xs text-text-secondary">{hint.hint}</p>
                </div>
              </div>

              {/* Error message */}
              {entry.error && (
                <div>
                  <p className="text-xs text-text-muted font-semibold uppercase tracking-wide mb-1">
                    Error Message
                  </p>
                  <p className="text-xs text-danger font-mono bg-[#1F0F0F] px-3 py-2 rounded-md
                                break-all">
                    {entry.error}
                  </p>
                </div>
              )}

              {/* URL */}
              {entry.url && (
                <div className="flex items-center gap-2">
                  <Link size={11} className="text-text-muted flex-shrink-0"/>
                  <p className="text-xs text-text-muted truncate">{entry.url}</p>
                  <button
                    onClick={() => navigator.clipboard.writeText(entry.url || '')}
                    className="text-[10px] text-accent hover:underline flex-shrink-0"
                  >
                    Copy URL
                  </button>
                </div>
              )}
              {entry.url && (
                <button
                  onClick={async()=>{
                    try {
                      const r=await fetch(`${API_BASE}/api/download`,{
                        method:'POST',headers:{'Content-Type':'application/json'},
                        body:JSON.stringify({url:entry.url,task:entry.task||'video'})
                      })
                      const d=await r.json()
                      if(d.job_id) onRetry('Re-queued — check the Downloader tab', true)
                      else onRetry('Failed: '+(d.error||'Unknown error'), false)
                    } catch { onRetry('Server offline — start the backend first', false) }
                  }}
                  style={{width:'100%',padding:'6px 12px',borderRadius:7,marginTop:4,
                    border:'1px solid var(--c-accent)',background:'var(--c-accent-bg)',
                    color:'var(--c-accent2)',cursor:'pointer',fontSize:11,fontWeight:600}}
                >
                  ↺ Retry this download
                </button>
              )}

              {/* Task + Code */}
              <div className="flex items-center gap-2">
                {entry.task && (
                  <Badge variant="muted" className="text-[10px]">{entry.task}</Badge>
                )}
                <Badge variant="muted" className="text-[10px] font-mono">{code}</Badge>
                {entry.ts && (
                  <span className="text-[10px] text-text-muted">
                    {new Date(entry.ts * 1000).toLocaleString()}
                  </span>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

export default function ErrorsPage() {
  const toast = useToast()
  const [errors, setErrors]   = useState<ErrorEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery]     = useState('')
  const [filter, setFilter]   = useState('all')
  const [clearing, setClearing] = useState(false)

  const load = () => {
    setLoading(true)
    fetch(`${API_BASE}/api/errors`)
      .then(r => r.json())
      .then(data => { setErrors(Array.isArray(data) ? data.reverse() : []); setLoading(false) })
      .catch(() => { toast.error('Failed to load error center'); setLoading(false) })
  }

  useEffect(() => { load() }, [])

  const handleClear = async () => {
    setClearing(true)
    try {
      await fetch(`${API_BASE}/api/errors`, { method:'DELETE' })
      setErrors([])
      toast.success('Error center cleared')
    } catch { toast.error('Failed to clear') }
    finally { setClearing(false) }
  }

  // Group by error code for summary
  const codeCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    errors.forEach(e => {
      const c = e.error_code || 'UNKNOWN'
      counts[c] = (counts[c] || 0) + 1
    })
    return Object.entries(counts).sort((a,b) => b[1]-a[1])
  }, [errors])

  const filtered = useMemo(() => {
    let e = errors
    if (filter !== 'all') e = e.filter(x => (x.error_code||'UNKNOWN') === filter)
    if (query.trim()) {
      const q = query.toLowerCase()
      e = e.filter(x =>
        x.title?.toLowerCase().includes(q) ||
        x.url?.toLowerCase().includes(q) ||
        x.error?.toLowerCase().includes(q) ||
        x.error_code?.toLowerCase().includes(q)
      )
    }
    return e
  }, [errors, query, filter])

  const ERROR_CODES = ['all', ...Object.keys(ERROR_HINTS)]

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-5 animate-fade-in">

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary mb-1">Error Center</h1>
          <p className="text-text-secondary text-sm">
            {errors.length} error{errors.length !== 1 ? 's' : ''} recorded — with fix hints
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" icon={<RefreshCw size={13}/>} onClick={load}>
            Refresh
          </Button>
          {errors.length > 0 && (
            <Button variant="danger" size="sm" loading={clearing}
              icon={<Trash2 size={13}/>} onClick={handleClear}>
              Clear All
            </Button>
          )}
        </div>
      </div>

      {/* Summary pills */}
      {codeCounts.length > 0 && (
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => setFilter('all')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold
                       transition-all border ${
              filter === 'all'
                ? 'bg-accent text-white border-accent'
                : 'bg-surface text-text-secondary border-border hover:border-border-bright'
            }`}>
            All ({errors.length})
          </button>
          {codeCounts.slice(0, 8).map(([code, count]) => {
            const hint = ERROR_HINTS[code] || ERROR_HINTS['UNKNOWN']
            return (
              <button key={code} onClick={() => setFilter(code)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs
                           font-semibold transition-all border ${
                  filter === code
                    ? 'bg-danger/20 text-danger border-danger/40'
                    : 'bg-surface text-text-secondary border-border hover:border-border-bright'
                }`}>
                {hint.label} ({count})
              </button>
            )
          })}
        </div>
      )}

      {/* Search */}
      <div className="relative bg-surface border border-border rounded-lg overflow-hidden
                      focus-within:border-accent transition-colors">
        <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
          <Search size={15} className="text-text-muted"/>
        </div>
        <input value={query} onChange={e => setQuery(e.target.value)}
          placeholder="Search errors by title, URL, or error code..."
          className="w-full bg-transparent pl-9 pr-4 py-2.5 text-sm text-text-primary
                     placeholder:text-text-muted outline-none"
          style={{ userSelect:'text' }}
        />
        {query && (
          <button onClick={() => setQuery('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-primary">
            <X size={13}/>
          </button>
        )}
      </div>

      {/* Error list */}
      <Card padding="none">
        {loading ? (
          <div>
            {[1,2,3].map(i => (
              <div key={i} className="flex items-center gap-4 px-5 py-4 border-b border-border">
                <Skeleton width={80} height={20} rounded="full"/>
                <Skeleton height={13} width="50%"/>
                <Skeleton width={60} height={13}/>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-4">
            <div className="w-14 h-14 rounded-2xl bg-surface3 flex items-center justify-center">
              {errors.length === 0
                ? <Shield size={24} className="text-success"/>
                : <AlertCircle size={24} className="text-text-muted"/>
              }
            </div>
            <div className="text-center">
              <p className="text-text-secondary font-semibold mb-1">
                {errors.length === 0 ? 'No errors recorded' : 'No results match your search'}
              </p>
              <p className="text-text-muted text-sm">
                {errors.length === 0
                  ? 'All your downloads completed successfully'
                  : 'Try a different search term or filter'}
              </p>
            </div>
          </div>
        ) : (
          <AnimatePresence mode="popLayout">
            {filtered.map((entry, i) => (
              <ErrorRow key={entry.ts || i} entry={entry} onRetry={(msg, ok) => ok ? toast.success(msg) : toast.error(msg)}/>
            ))}
          </AnimatePresence>
        )}
      </Card>
    </div>
  )
}
